import React, { createContext, useContext, useState, useRef, useCallback, useEffect } from 'react';
import { TransferTask, MediaItem } from '../types';
import { UploadWorkerPool, CHUNK_SIZE } from '../services/uploader';
import { DownloadWorkerPool } from '../services/downloader';
import { ApiClient } from '../services/api';
import { IdbService } from '../services/idb';

export interface DriveUploadItem {
  file: File;
  folderId: string | null;
  isDocument: boolean;
}

interface TransferContextType {
  transfers: TransferTask[];
  isDrawerOpen: boolean;
  setIsDrawerOpen: (open: boolean) => void;
  concurrency: number;
  setConcurrency: (val: number) => void;
  queueUploads: (files: File[], targetAlbumId?: string | null, uploadedBy?: string) => void;
  queueDriveUploads: (items: DriveUploadItem[], uploadedBy?: string) => void;
  startDownload: (media: MediaItem, isShareToken?: string) => void;
  queueBatchDownloads: (items: MediaItem[], maxConcurrent?: number) => void;
  pauseTransfer: (id: string) => void;
  resumeTransfer: (id: string) => void;
  cancelTransfer: (id: string) => void;
  cancelAllManualUploads: () => Promise<void>;
  clearCompleted: () => void;
  totalActiveCount: number;
  aggregateSpeed: number; // Bytes per sec
}

const TransferContext = createContext<TransferContextType | null>(null);

export function TransferProvider({ children }: { children: React.ReactNode }) {
  const [transfers, setTransfers] = useState<TransferTask[]>(() => {
    try {
      const saved = localStorage.getItem('cloudvault_transfers');
      if (saved) {
        const parsed = JSON.parse(saved);
        if (Array.isArray(parsed)) {
          // Reset any running/queued tasks to paused/cancelled since File objects cannot persist across reloads
          return parsed.map((t: any) => ({
            ...t,
            speedBytesPerSec: 0,
            status: t.status === 'running' || t.status === 'queued' ? 'paused' : t.status
          }));
        }
      }
    } catch (e) {
      console.warn('Failed to restore transfers from localStorage', e);
    }
    return [];
  });
  const [isDrawerOpen, setIsDrawerOpen] = useState(false);
  const [concurrency, setConcurrencyState] = useState<number>(() => {
    const saved = localStorage.getItem('vault_concurrency');
    return saved ? parseInt(saved, 10) : 3;
  });

  const uploadPools = useRef<Map<string, UploadWorkerPool>>(new Map());
  const downloadPools = useRef<Map<string, DownloadWorkerPool>>(new Map());
  const driveBatchTokenRef = useRef<number>(0);
  const cancelledIdsRef = useRef<Set<string>>(new Set());

  // Persist transfers to localStorage on changes (excluding non-serializable File refs)
  useEffect(() => {
    try {
      const serializable = transfers.map(t => {
        const { fileRef, ...rest } = t;
        return rest;
      });
      localStorage.setItem('cloudvault_transfers', JSON.stringify(serializable));
    } catch (e) {
      console.warn('Failed to save transfers to localStorage', e);
    }
  }, [transfers]);

  const setConcurrency = (val: number) => {
    const clamped = Math.max(1, Math.min(val, 4));
    setConcurrencyState(clamped);
    localStorage.setItem('vault_concurrency', String(clamped));
  };

  // Online / Offline recovery
  useEffect(() => {
    const handleOnline = () => {
      transfers.forEach(t => {
        if (t.status === 'paused') {
          resumeTransfer(t.id);
        }
      });
    };

    window.addEventListener('online', handleOnline);
    return () => window.removeEventListener('online', handleOnline);
  }, [transfers]);

  const updateTask = useCallback((id: string, updates: Partial<TransferTask>) => {
    setTransfers(prev => prev.map(t => (t.id === id ? { ...t, ...updates } : t)));
  }, []);

  const startNextUpload = useCallback(async (
    task: TransferTask,
    opts?: { silentEvents?: boolean; skipDuplicateCheck?: boolean }
  ) => {
    if (!task.fileRef) return;

    const pool = new UploadWorkerPool(task.fileRef, task.targetAlbumId, {
      concurrency: task.inDrive ? 1 : concurrency,
      uploadedBy: task.uploadedBy,
      folderId: task.folderId,
      inDrive: task.inDrive,
      isDocument: task.isDocument,
      pacingDelayMs: task.inDrive ? 1500 : 0,
      skipDuplicateCheck: opts?.skipDuplicateCheck,
      onProgress: (p) => {
        updateTask(task.id, {
          progressBytes: p.progressBytes,
          speedBytesPerSec: p.speedBytesPerSec,
          completedChunks: p.completedChunks,
          status: 'running'
        });
      }
    });

    uploadPools.current.set(task.id, pool);
    updateTask(task.id, { status: 'running' });

    try {
      const res = await pool.start();
      if (res.duplicate) {
        updateTask(task.id, {
          status: 'completed',
          progressBytes: task.totalBytes,
          speedBytesPerSec: 0,
          error: 'Duplicate: already backed up'
        });
      } else {
        updateTask(task.id, {
          status: 'completed',
          progressBytes: task.totalBytes,
          speedBytesPerSec: 0
        });
        if (!opts?.silentEvents) {
          window.dispatchEvent(new CustomEvent('vault-media-uploaded'));
          if (task.inDrive) {
            window.dispatchEvent(new CustomEvent('vault-drive-uploaded'));
          }
        }
      }
    } catch (err: any) {
      if (err.message !== 'Upload cancelled by user') {
        updateTask(task.id, {
          status: 'error',
          error: err.message,
          speedBytesPerSec: 0
        });
      }
    } finally {
      uploadPools.current.delete(task.id);
    }
  }, [concurrency, updateTask]);

  const queueUploads = useCallback((files: File[], targetAlbumId: string | null = null, uploadedBy: string = 'Malachi') => {
    if (files.length === 0) return;

    const newTasks: TransferTask[] = files.map(file => {
      const id = `${file.name}_${file.size}_${file.lastModified}`;
      const totalChunks = Math.max(1, Math.ceil(file.size / CHUNK_SIZE));
      return {
        id,
        type: 'upload',
        fileName: file.name,
        fileSize: file.size,
        mimeType: file.type || 'application/octet-stream',
        status: 'queued',
        progressBytes: 0,
        totalBytes: file.size,
        speedBytesPerSec: 0,
        totalChunks,
        completedChunks: 0,
        fileRef: file,
        targetAlbumId,
        uploadedBy
      };
    });

    setTransfers(prev => {
      const existingIds = new Set(prev.map(t => t.id));
      const fresh = newTasks.filter(t => !existingIds.has(t.id));
      return [...prev, ...fresh];
    });

    setIsDrawerOpen(true);

    newTasks.forEach(task => {
      startNextUpload(task);
    });
  }, [startNextUpload]);

  const queueDriveUploads = useCallback(async (items: DriveUploadItem[], uploadedBy: string = 'Malachi') => {
    if (items.length === 0) return;

    // 1. Batch pre-check duplicates once per folder instead of per-file D1 queries
    const dupKeysByFolder = new Map<string, Set<string>>();
    const filesByFolder = new Map<string, { folderId: string | null; files: { file_name: string; file_size: number }[] }>();

    for (const item of items) {
      const key = item.folderId || 'root';
      if (!filesByFolder.has(key)) {
        filesByFolder.set(key, { folderId: item.folderId, files: [] });
      }
      filesByFolder.get(key)!.files.push({
        file_name: item.file.name,
        file_size: item.file.size
      });
    }

    await Promise.all(
      Array.from(filesByFolder.entries()).map(async ([folderKey, group]) => {
        try {
          const res = await ApiClient.fetchWithAuth('/api/media/check-duplicate', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              folder_id: group.folderId,
              in_drive: true,
              files: group.files
            })
          });
          if (res.ok) {
            const data = await res.json() as { existingKeys?: string[] };
            dupKeysByFolder.set(folderKey, new Set(data.existingKeys || []));
          }
        } catch {
          // Fallback cleanly if batch check fails
        }
      })
    );

    const newTasks: TransferTask[] = [];
    const tasksToUpload: TransferTask[] = [];
    let batchCheckedAllFolders = dupKeysByFolder.size === filesByFolder.size;

    for (const { file, folderId, isDocument } of items) {
      const id = `drive_${folderId || 'root'}_${file.name}_${file.size}_${file.lastModified}`;
      const totalChunks = Math.max(1, Math.ceil(file.size / CHUNK_SIZE));
      const folderKey = folderId || 'root';
      const dupSet = dupKeysByFolder.get(folderKey);
      const isDuplicate = dupSet ? dupSet.has(`${file.name.trim()}::${file.size}`) : false;

      const task: TransferTask = {
        id,
        type: 'upload',
        fileName: file.name,
        fileSize: file.size,
        mimeType: file.type || 'application/octet-stream',
        status: isDuplicate ? 'completed' : 'queued',
        progressBytes: isDuplicate ? file.size : 0,
        totalBytes: file.size,
        speedBytesPerSec: 0,
        error: isDuplicate ? 'Duplicate: already backed up' : undefined,
        totalChunks,
        completedChunks: isDuplicate ? totalChunks : 0,
        fileRef: isDuplicate ? undefined : file,
        targetAlbumId: null,
        folderId,
        inDrive: true,
        isDocument,
        uploadedBy
      };

      newTasks.push(task);
      if (!isDuplicate) {
        tasksToUpload.push(task);
      }
    }

    setTransfers(prev => {
      const existingIds = new Set(prev.map(t => t.id));
      const fresh = newTasks.filter(t => !existingIds.has(t.id));
      return [...prev, ...fresh];
    });

    setIsDrawerOpen(true);

    if (tasksToUpload.length === 0) return;

    // 2. Run Drive bulk uploads with bounded concurrency (2 files at a time)
    // and throttled refresh events (at most once every 12s + once at batch end)
    let index = 0;
    let lastEmitAt = Date.now();
    const maxConcurrentFiles = 2;
    const batchToken = driveBatchTokenRef.current;

    const runNext = async () => {
      while (index < tasksToUpload.length) {
        if (batchToken !== driveBatchTokenRef.current) break;
        const task = tasksToUpload[index++];
        if (!task) break;
        if (cancelledIdsRef.current.has(task.id)) {
          cancelledIdsRef.current.delete(task.id);
          continue;
        }
        try {
          await startNextUpload(task, {
            silentEvents: true,
            skipDuplicateCheck: batchCheckedAllFolders
          });
        } catch (err) {
          console.warn('Drive upload task failed cleanly:', err);
        }
        if (batchToken !== driveBatchTokenRef.current) break;
        const now = Date.now();
        if (now - lastEmitAt >= 12000) {
          lastEmitAt = now;
          window.dispatchEvent(new CustomEvent('vault-drive-uploaded'));
        }
      }
    };

    const workers = Math.min(maxConcurrentFiles, tasksToUpload.length);
    const workerPromises: Promise<void>[] = [];
    for (let i = 0; i < workers; i++) {
      workerPromises.push(runNext());
    }

    await Promise.all(workerPromises);
    window.dispatchEvent(new CustomEvent('vault-drive-uploaded'));
    window.dispatchEvent(new CustomEvent('vault-media-uploaded'));
  }, [startNextUpload]);

  const startDownload = useCallback(async (media: MediaItem, isShareToken?: string) => {
    const id = `dl_${media.id}`;
    const totalChunks = media.total_chunks || 1;

    const task: TransferTask = {
      id,
      type: 'download',
      fileName: media.file_name,
      fileSize: media.file_size,
      mimeType: media.mime_type,
      status: 'running',
      progressBytes: 0,
      totalBytes: media.file_size,
      speedBytesPerSec: 0,
      totalChunks,
      completedChunks: 0,
      mediaRef: media
    };

    setTransfers(prev => [task, ...prev.filter(t => t.id !== id)]);
    setIsDrawerOpen(true);

    const pool = new DownloadWorkerPool(media, {
      concurrency,
      isShareToken,
      onProgress: (p) => {
        updateTask(id, {
          progressBytes: p.progressBytes,
          speedBytesPerSec: p.speedBytesPerSec,
          completedChunks: p.completedChunks,
          status: 'running'
        });
      }
    });

    downloadPools.current.set(id, pool);

    try {
      await pool.start();
      updateTask(id, {
        status: 'completed',
        progressBytes: media.file_size,
        speedBytesPerSec: 0
      });
    } catch (err: any) {
      if (err.message !== 'Download cancelled') {
        updateTask(id, {
          status: 'error',
          error: err.message,
          speedBytesPerSec: 0
        });
      }
    } finally {
      downloadPools.current.delete(id);
    }
  }, [concurrency, updateTask]);

  // Batch queue download for restore (processes files sequentially or 2 at a time for mobile RAM safety)
  const queueBatchDownloads = useCallback(async (items: MediaItem[], maxConcurrent = 2) => {
    if (items.length === 0) return;

    setIsDrawerOpen(true);

    // Initial batch tasks state
    const batchTasks: TransferTask[] = items.map(media => ({
      id: `dl_${media.id}`,
      type: 'download',
      fileName: media.file_name,
      fileSize: media.file_size,
      mimeType: media.mime_type,
      status: 'queued',
      progressBytes: 0,
      totalBytes: media.file_size,
      speedBytesPerSec: 0,
      totalChunks: media.total_chunks || 1,
      completedChunks: 0,
      mediaRef: media
    }));

    setTransfers(prev => {
      const existingIds = new Set(prev.map(t => t.id));
      const fresh = batchTasks.filter(t => !existingIds.has(t.id));
      return [...fresh, ...prev];
    });

    // Execute through queue with bounded concurrency (default 2)
    let queueIdx = 0;
    const worker = async () => {
      while (queueIdx < items.length) {
        const item = items[queueIdx++];
        if (!item) break;
        const id = `dl_${item.id}`;

        updateTask(id, { status: 'running' });

        const pool = new DownloadWorkerPool(item, {
          concurrency: 2, // 2 parallel chunk workers per file
          onProgress: (p) => {
            updateTask(id, {
              progressBytes: p.progressBytes,
              speedBytesPerSec: p.speedBytesPerSec,
              completedChunks: p.completedChunks,
              status: 'running'
            });
          }
        });

        downloadPools.current.set(id, pool);

        try {
          await pool.start();
          updateTask(id, {
            status: 'completed',
            progressBytes: item.file_size,
            speedBytesPerSec: 0
          });
        } catch (err: any) {
          if (err.message !== 'Download cancelled') {
            updateTask(id, {
              status: 'error',
              error: err.message,
              speedBytesPerSec: 0
            });
          }
        } finally {
          downloadPools.current.delete(id);
        }

        // Brief delay between files so mobile browser garbage collector releases memory
        await new Promise(r => setTimeout(r, 600));
      }
    };

    const runners: Promise<void>[] = [];
    const poolSize = Math.min(maxConcurrent, items.length);
    for (let i = 0; i < poolSize; i++) {
      runners.push(worker());
    }
  }, [updateTask]);

  const pauseTransfer = useCallback((id: string) => {
    const uploadPool = uploadPools.current.get(id);
    if (uploadPool) {
      uploadPool.pause();
    }
    const dlPool = downloadPools.current.get(id);
    if (dlPool) {
      dlPool.pause();
    }
    updateTask(id, { status: 'paused', speedBytesPerSec: 0 });
  }, [updateTask]);

  const resumeTransfer = useCallback((id: string) => {
    const task = transfers.find(t => t.id === id);
    if (!task) return;

    if (task.type === 'upload' && task.fileRef) {
      startNextUpload(task);
    } else if (task.type === 'download' && task.mediaRef) {
      startDownload(task.mediaRef);
    }
  }, [transfers, startNextUpload, startDownload]);

  const cancelTransfer = useCallback((id: string) => {
    cancelledIdsRef.current.add(id);
    const uploadPool = uploadPools.current.get(id);
    if (uploadPool) {
      uploadPool.cancel();
      uploadPools.current.delete(id);
    }
    const dlPool = downloadPools.current.get(id);
    if (dlPool) {
      dlPool.cancel();
      downloadPools.current.delete(id);
    }
    setTransfers(prev => prev.filter(t => t.id !== id));
    IdbService.clearUploadChunks(id).catch(() => {});
  }, []);

  const cancelAllManualUploads = useCallback(async () => {
    // 1. Signal any active bulk Drive upload loops to stop picking up new files
    driveBatchTokenRef.current += 1;

    // 2. Abort all in-flight fetch requests cleanly across all active upload pools
    for (const pool of uploadPools.current.values()) {
      pool.cancel();
    }
    uploadPools.current.clear();

    // 3. Remove all manual upload items from React state (and localStorage via effect)
    setTransfers(prev => prev.filter(t => t.type !== 'upload'));

    // 4. Clear all persisted partial chunk metadata from IndexedDB
    try {
      await IdbService.clearAllUploadChunks();
    } catch (e) {
      console.warn('Failed to clear IndexedDB upload chunks:', e);
    }
  }, []);

  const clearCompleted = useCallback(() => {
    setTransfers(prev => prev.filter(t => t.status !== 'completed'));
  }, []);

  const totalActiveCount = transfers.filter(t => t.status === 'running' || t.status === 'queued').length;
  const aggregateSpeed = transfers.reduce((sum, t) => t.status === 'running' ? sum + t.speedBytesPerSec : sum, 0);

  return (
    <TransferContext.Provider value={{
      transfers,
      isDrawerOpen,
      setIsDrawerOpen,
      concurrency,
      setConcurrency,
      queueUploads,
      queueDriveUploads,
      startDownload,
      queueBatchDownloads,
      pauseTransfer,
      resumeTransfer,
      cancelTransfer,
      cancelAllManualUploads,
      clearCompleted,
      totalActiveCount,
      aggregateSpeed
    }}>
      {children}
    </TransferContext.Provider>
  );
}

export function useTransfer() {
  const context = useContext(TransferContext);
  if (!context) {
    throw new Error('useTransfer must be used within a TransferProvider');
  }
  return context;
}
