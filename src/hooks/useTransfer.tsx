import React, { createContext, useContext, useState, useRef, useCallback, useEffect } from 'react';
import { TransferTask, MediaItem } from '../types';
import { UploadWorkerPool, CHUNK_SIZE } from '../services/uploader';
import { DownloadWorkerPool } from '../services/downloader';

interface TransferContextType {
  transfers: TransferTask[];
  isDrawerOpen: boolean;
  setIsDrawerOpen: (open: boolean) => void;
  concurrency: number;
  setConcurrency: (val: number) => void;
  queueUploads: (files: File[], targetAlbumId?: string | null) => void;
  startDownload: (media: MediaItem, isShareToken?: string) => void;
  pauseTransfer: (id: string) => void;
  resumeTransfer: (id: string) => void;
  cancelTransfer: (id: string) => void;
  clearCompleted: () => void;
  totalActiveCount: number;
  aggregateSpeed: number; // Bytes per sec
}

const TransferContext = createContext<TransferContextType | null>(null);

export function TransferProvider({ children }: { children: React.ReactNode }) {
  const [transfers, setTransfers] = useState<TransferTask[]>([]);
  const [isDrawerOpen, setIsDrawerOpen] = useState(false);
  const [concurrency, setConcurrencyState] = useState<number>(() => {
    const saved = localStorage.getItem('vault_concurrency');
    return saved ? parseInt(saved, 10) : 3;
  });

  const uploadPools = useRef<Map<string, UploadWorkerPool>>(new Map());
  const downloadPools = useRef<Map<string, DownloadWorkerPool>>(new Map());

  const setConcurrency = (val: number) => {
    const clamped = Math.max(1, Math.min(val, 4));
    setConcurrencyState(clamped);
    localStorage.setItem('vault_concurrency', String(clamped));
  };

  // Online / Offline recovery
  useEffect(() => {
    const handleOnline = () => {
      // Automatically resume running or paused tasks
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

  const startNextUpload = useCallback(async (task: TransferTask) => {
    if (!task.fileRef) return;

    const pool = new UploadWorkerPool(task.fileRef, task.targetAlbumId, {
      concurrency,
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
        // Dispatch event for UI timeline refresh
        window.dispatchEvent(new CustomEvent('vault-media-uploaded'));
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

  const queueUploads = useCallback((files: File[], targetAlbumId: string | null = null) => {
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
        targetAlbumId
      };
    });

    setTransfers(prev => {
      // Filter out duplicates already in transfer list
      const existingIds = new Set(prev.map(t => t.id));
      const fresh = newTasks.filter(t => !existingIds.has(t.id));
      return [...prev, ...fresh];
    });

    setIsDrawerOpen(true);

    // Trigger upload execution
    newTasks.forEach(task => {
      startNextUpload(task);
    });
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
      startDownload,
      pauseTransfer,
      resumeTransfer,
      cancelTransfer,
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
