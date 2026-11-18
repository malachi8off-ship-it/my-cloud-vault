// Parallel Resumable Download Manager with Zero-RAM Disk Streaming & IDB Fallback
import { ApiClient } from './api';
import { IdbService } from './idb';
import { MediaItem, MediaChunk } from '../types';

export interface DownloadOptions {
  concurrency?: number; // 1-4 workers, default 3
  isShareToken?: string; // if downloading via public share link
  onProgress?: (progress: {
    progressBytes: number;
    totalBytes: number;
    speedBytesPerSec: number;
    completedChunks: number;
    totalChunks: number;
    percentage: number;
  }) => void;
}

export class DownloadWorkerPool {
  private media: MediaItem;
  private concurrency: number;
  private isShareToken?: string;
  private abortControllers: Map<number, AbortController> = new Map();
  private isPaused = false;
  private isCancelled = false;
  private onProgress?: DownloadOptions['onProgress'];

  // Speed calculation
  private lastProgressBytes = 0;
  private lastProgressTime = Date.now();

  constructor(media: MediaItem, options: DownloadOptions = {}) {
    this.media = media;
    this.concurrency = Math.max(1, Math.min(options.concurrency || 3, 4));
    this.isShareToken = options.isShareToken;
    this.onProgress = options.onProgress;
  }

  async start(): Promise<void> {
    this.isPaused = false;
    this.isCancelled = false;

    // 1. Fetch chunks list if not already present
    let chunks: MediaChunk[] = this.media.chunks || [];
    if (chunks.length === 0) {
      if (this.isShareToken) {
        const res = await fetch(ApiClient.getFullUrl(`/api/share/${this.isShareToken}/meta`));
        const data = await res.json() as any;
        chunks = data.media?.chunks || [];
      } else {
        const res = await ApiClient.fetchWithAuth(`/api/media/${this.media.id}`);
        const data = await res.json() as any;
        chunks = data.chunks || [];
      }
    }

    if (chunks.length === 0) {
      throw new Error('No chunks found for this file');
    }

    // Sort chunks by chunk_index
    chunks.sort((a, b) => a.chunk_index - b.chunk_index);
    const totalChunks = chunks.length;

    // Check if browser supports showSaveFilePicker
    const supportsSaveFilePicker = 'showSaveFilePicker' in window && typeof (window as any).showSaveFilePicker === 'function';

    if (supportsSaveFilePicker) {
      await this.downloadWithZeroRamStreaming(chunks);
    } else {
      await this.downloadWithIdbFallback(chunks);
    }
  }

  /**
   * Zero-RAM disk streaming via FileSystemWritableFileStream
   */
  private async downloadWithZeroRamStreaming(chunks: MediaChunk[]): Promise<void> {
    let fileHandle: any;
    try {
      fileHandle = await (window as any).showSaveFilePicker({
        suggestedName: this.media.file_name,
        types: [{
          description: 'Media File',
          accept: { [this.media.mime_type || 'application/octet-stream']: [] }
        }]
      });
    } catch (err: any) {
      if (err.name === 'AbortError') return; // User cancelled file picker
      // Fallback to IDB if file picker fails
      await this.downloadWithIdbFallback(chunks);
      return;
    }

    const writable: any = await fileHandle.createWritable();

    let nextCommitIndex = 0;
    const downloadedBuffers = new Map<number, ArrayBuffer>();
    let downloadedBytes = 0;

    const commitAvailableChunks = async () => {
      while (downloadedBuffers.has(nextCommitIndex)) {
        const buffer = downloadedBuffers.get(nextCommitIndex)!;
        await writable.write(buffer);
        downloadedBuffers.delete(nextCommitIndex);
        nextCommitIndex++;
      }
    };

    let currentChunkIdx = 0;
    const workerPromises: Promise<void>[] = [];

    const runWorker = async (workerId: number) => {
      if (workerId > 0) {
        await new Promise(r => setTimeout(r, workerId * 300));
      }

      while (currentChunkIdx < chunks.length) {
        if (this.isPaused || this.isCancelled) return;

        const idx = currentChunkIdx++;
        if (idx >= chunks.length) break;

        const buffer = await this.fetchChunkBuffer(chunks[idx].chunk_index);
        if (!buffer) return;

        downloadedBuffers.set(chunks[idx].chunk_index, buffer);
        downloadedBytes += buffer.byteLength;
        this.reportProgress(downloadedBytes, chunks.length, nextCommitIndex);

        await commitAvailableChunks();
      }
    };

    const activeWorkers = Math.min(this.concurrency, chunks.length);
    for (let w = 0; w < activeWorkers; w++) {
      workerPromises.push(runWorker(w));
    }

    await Promise.all(workerPromises);

    if (this.isCancelled) {
      await writable.abort();
      throw new Error('Download cancelled');
    }

    if (this.isPaused) {
      return;
    }

    // Flush any remaining
    await commitAvailableChunks();
    await writable.close();
  }

  /**
   * IDB fallback for mobile WebViews / Safari
   */
  private async downloadWithIdbFallback(chunks: MediaChunk[]): Promise<void> {
    const existing = await IdbService.getDownloadChunks(this.media.id);
    const completedSet = new Set(existing.map(c => c.chunk_index));
    let downloadedBytes = existing.reduce((sum, c) => sum + c.data.byteLength, 0);

    const pendingChunks = chunks.filter(c => !completedSet.has(c.chunk_index));

    let currentPendingIdx = 0;
    const workerPromises: Promise<void>[] = [];

    const runWorker = async (workerId: number) => {
      if (workerId > 0) {
        await new Promise(r => setTimeout(r, workerId * 300));
      }

      while (currentPendingIdx < pendingChunks.length) {
        if (this.isPaused || this.isCancelled) return;

        const chunk = pendingChunks[currentPendingIdx++];
        if (!chunk) break;

        const buffer = await this.fetchChunkBuffer(chunk.chunk_index);
        if (!buffer) return;

        await IdbService.saveDownloadChunk(this.media.id, chunk.chunk_index, buffer);
        downloadedBytes += buffer.byteLength;
        completedSet.add(chunk.chunk_index);
        this.reportProgress(downloadedBytes, chunks.length, completedSet.size);
      }
    };

    const activeWorkers = Math.min(this.concurrency, pendingChunks.length);
    for (let w = 0; w < activeWorkers; w++) {
      workerPromises.push(runWorker(w));
    }

    await Promise.all(workerPromises);

    if (this.isCancelled) {
      await IdbService.clearDownloadChunks(this.media.id);
      throw new Error('Download cancelled');
    }

    if (this.isPaused) {
      return;
    }

    // Stitch chunks into Blob
    const allStored = await IdbService.getDownloadChunks(this.media.id);
    const sortedParts = allStored.sort((a, b) => a.chunk_index - b.chunk_index).map(c => c.data);
    const fullBlob = new Blob(sortedParts, { type: this.media.mime_type || 'application/octet-stream' });

    // Trigger browser download
    const url = URL.createObjectURL(fullBlob);
    const a = document.createElement('a');
    a.href = url;
    a.download = this.media.file_name;
    document.body.appendChild(a);
    a.click();
    // 60-second delay before revoking to give mobile WebViews & Android browsers enough time to complete saving
    setTimeout(() => {
      document.body.removeChild(a);
      URL.revokeObjectURL(url);
    }, 60000);

    // Purge temporary IDB cache
    await IdbService.clearDownloadChunks(this.media.id);
  }

  private async fetchChunkBuffer(chunkIndex: number): Promise<ArrayBuffer | null> {
    const controller = new AbortController();
    this.abortControllers.set(chunkIndex, controller);

    try {
      const endpoint = this.isShareToken
        ? `/api/share/${this.isShareToken}/chunk/${chunkIndex}`
        : `/api/media/${this.media.id}/chunk/${chunkIndex}`;

      const res = this.isShareToken
        ? await fetch(ApiClient.getFullUrl(endpoint), { signal: controller.signal })
        : await ApiClient.fetchWithAuth(endpoint, { signal: controller.signal });

      this.abortControllers.delete(chunkIndex);

      if (!res.ok) {
        throw new Error(`Failed to download chunk ${chunkIndex} (HTTP ${res.status})`);
      }

      return await res.arrayBuffer();
    } catch (err: any) {
      this.abortControllers.delete(chunkIndex);
      if (err.name === 'AbortError') return null;
      throw err;
    }
  }

  private reportProgress(currentBytes: number, totalChunks: number, completedCount: number): void {
    if (!this.onProgress) return;

    const now = Date.now();
    const timeDelta = (now - this.lastProgressTime) / 1000;
    let speedBytesPerSec = 0;

    if (timeDelta > 0.5) {
      const bytesDelta = currentBytes - this.lastProgressBytes;
      speedBytesPerSec = Math.max(0, Math.round(bytesDelta / timeDelta));
      this.lastProgressBytes = currentBytes;
      this.lastProgressTime = now;
    }

    const percentage = Math.min(100, Math.round((currentBytes / this.media.file_size) * 100));

    this.onProgress({
      progressBytes: currentBytes,
      totalBytes: this.media.file_size,
      speedBytesPerSec,
      completedChunks: completedCount,
      totalChunks,
      percentage
    });
  }

  pause(): void {
    this.isPaused = true;
    for (const ctrl of this.abortControllers.values()) {
      ctrl.abort();
    }
    this.abortControllers.clear();
  }

  cancel(): void {
    this.isCancelled = true;
    for (const ctrl of this.abortControllers.values()) {
      ctrl.abort();
    }
    this.abortControllers.clear();
  }
}
