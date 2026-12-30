// Parallel Resumable Upload Engine (8 MB Chunking for Cloudflare Worker RAM safety)
import { ApiClient } from './api';
import { IdbService } from './idb';
import { generateThumbnail } from './thumbnail';
import { StoredChunkMeta } from '../types';

export const CHUNK_SIZE = 8 * 1024 * 1024; // 8 MB in bytes (Cloudflare Worker safe)
export const LOCAL_CHUNK_SIZE = 20 * 1024 * 1024; // 20 MB in bytes (Local Direct Helper)
export const LOCAL_HELPER_URL = 'http://localhost:8765';
export type UploadEngineMode = 'cloudflare' | 'local';

const UPLOAD_ENGINE_KEY = 'vault_upload_engine';
const RETRY_DELAYS_MS = [3000, 6000, 12000, 20000]; // 4 retries with exponential backoff

export function getStoredUploadEngine(): UploadEngineMode {
  try {
    return localStorage.getItem(UPLOAD_ENGINE_KEY) === 'local' ? 'local' : 'cloudflare';
  } catch {
    return 'cloudflare';
  }
}

export function setStoredUploadEngine(mode: UploadEngineMode): void {
  try {
    localStorage.setItem(UPLOAD_ENGINE_KEY, mode);
  } catch {}
}

export async function checkLocalHelperHealth(timeoutMs = 1500): Promise<{
  connected: boolean;
  chunkSizeMb?: number;
  telegramConfigured?: boolean;
}> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const res = await fetch(`${LOCAL_HELPER_URL}/health`, {
      method: 'GET',
      signal: controller.signal
    });
    if (!res.ok) return { connected: false };
    const data = await res.json().catch(() => null) as any;
    if (!data || !data.ok) return { connected: false };
    return {
      connected: true,
      chunkSizeMb: typeof data.chunk_size_mb === 'number' ? data.chunk_size_mb : 20,
      telegramConfigured: data.telegram_configured !== false
    };
  } catch {
    return { connected: false };
  } finally {
    clearTimeout(timer);
  }
}

export interface UploadOptions {
  concurrency?: number; // 1 - 4 workers, default 3
  uploadEngine?: UploadEngineMode;
  chunkSize?: number;
  uploadedBy?: string;
  folderId?: string | null;
  inDrive?: boolean;
  isDocument?: boolean;
  pacingDelayMs?: number;
  skipDuplicateCheck?: boolean;
  onProgress?: (progress: {
    progressBytes: number;
    totalBytes: number;
    speedBytesPerSec: number;
    completedChunks: number;
    totalChunks: number;
    percentage: number;
  }) => void;
  onRetry?: (info: {
    chunkIndex: number;
    totalChunks: number;
    attempt: number;
    maxAttempts: number;
    delayMs: number;
    reason: string;
  }) => void;
  onDuplicateSkipped?: () => void;
}

export class UploadWorkerPool {
  private file: File;
  private fingerprint: string;
  private mediaId: string;
  private albumId: string | null;
  private folderId: string | null;
  private inDrive: boolean;
  private isDocument: boolean;
  private pacingDelayMs: number;
  private skipDuplicateCheck: boolean;
  private uploadedBy: string;
  private concurrency: number;
  private uploadEngine: UploadEngineMode;
  private chunkSize: number;
  private totalChunks: number;
  private abortControllers: Map<number, AbortController> = new Map();
  private commitAbortController: AbortController | null = null;
  private isPaused = false;
  private isCancelled = false;
  private onProgress?: UploadOptions['onProgress'];
  private onRetry?: UploadOptions['onRetry'];

  // Speed calculation
  private lastProgressBytes = 0;
  private lastProgressTime = Date.now();

  constructor(file: File, albumId: string | null = null, options: UploadOptions = {}) {
    this.file = file;
    this.folderId = options.folderId ?? null;
    this.inDrive = !!options.inDrive;
    this.isDocument = !!options.isDocument;
    this.pacingDelayMs = options.pacingDelayMs ?? (this.inDrive ? 1500 : 0);
    this.skipDuplicateCheck = !!options.skipDuplicateCheck;
    this.fingerprint = this.inDrive
      ? `drive_${this.folderId || 'root'}_${file.name}_${file.size}_${file.lastModified}`
      : `${file.name}_${file.size}_${file.lastModified}`;
    this.mediaId = crypto.randomUUID();
    this.albumId = albumId;
    this.uploadedBy = options.uploadedBy || 'Malachi';
    this.concurrency = this.inDrive
      ? Math.max(1, Math.min(options.concurrency || 1, 2))
      : Math.max(1, Math.min(options.concurrency || 3, 4));
    this.uploadEngine = options.uploadEngine || 'cloudflare';
    this.chunkSize = options.chunkSize || (this.uploadEngine === 'local' ? LOCAL_CHUNK_SIZE : CHUNK_SIZE);
    this.totalChunks = Math.max(1, Math.ceil(file.size / this.chunkSize));
    this.onProgress = options.onProgress;
    this.onRetry = options.onRetry;
  }

  getPaused(): boolean {
    return this.isPaused;
  }

  getCancelled(): boolean {
    return this.isCancelled;
  }

  getFingerprint(): string {
    return this.fingerprint;
  }

  getMediaId(): string {
    return this.mediaId;
  }

  /**
   * Run duplicate check
   */
  async checkDuplicate(): Promise<boolean> {
    try {
      const res = await ApiClient.fetchWithAuth('/api/media/check-duplicate', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          file_name: this.file.name,
          file_size: this.file.size,
          ...(this.inDrive ? { folder_id: this.folderId, in_drive: true } : {})
        })
      });

      if (res.ok) {
        const data = await res.json() as any;
        return !!data.exists;
      }
      return false;
    } catch {
      return false;
    }
  }

  private async withTimeoutFallback<T>(promise: Promise<T>, ms: number, fallback: T): Promise<T> {
    let timer: ReturnType<typeof setTimeout> | null = null;
    try {
      return await Promise.race([
        promise,
        new Promise<T>((resolve) => {
          timer = setTimeout(() => resolve(fallback), ms);
        })
      ]);
    } catch {
      return fallback;
    } finally {
      if (timer) clearTimeout(timer);
    }
  }

  /**
   * Start or resume the parallel chunk upload
   */
  async start(): Promise<{ mediaId: string; duplicate?: boolean; paused?: boolean; committed?: boolean }> {
    this.isPaused = false;
    this.isCancelled = false;

    // 1. Check duplicate (unless already batch-checked)
    if (!this.skipDuplicateCheck) {
      const isDuplicate = await this.checkDuplicate();
      if (this.isCancelled) throw new Error('Upload cancelled by user');
      if (this.isPaused) return { mediaId: '', paused: true, committed: false };
      if (isDuplicate) {
        return { mediaId: '', duplicate: true };
      }
    }

    // 2. Read already uploaded chunks from IndexedDB (with timeout safeguard)
    let existingChunks = await this.withTimeoutFallback(
      IdbService.getUploadChunks(this.fingerprint),
      5000,
      []
    );
    // Discard stale partial chunks if they were created under a different chunkSize (e.g. switching 8 MB <-> 20 MB)
    const hasMismatchedChunkSize = existingChunks.some(
      (c) => c.chunk_size > this.chunkSize || (c.chunk_index < this.totalChunks - 1 && c.chunk_size !== this.chunkSize)
    );
    if (hasMismatchedChunkSize) {
      await this.withTimeoutFallback(IdbService.clearUploadChunks(this.fingerprint), 4000, undefined);
      existingChunks = [];
    }
    const completedIndices = new Set(existingChunks.map(c => c.chunk_index));
    const completedChunksMap = new Map<number, StoredChunkMeta>();
    existingChunks.forEach(c => completedChunksMap.set(c.chunk_index, c));

    // Calculate initial progress
    let uploadedBytes = 0;
    for (const c of existingChunks) {
      uploadedBytes += c.chunk_size;
    }
    this.lastProgressBytes = uploadedBytes;
    this.lastProgressTime = Date.now();
    this.reportProgress(uploadedBytes, completedChunksMap.size);

    // 3. Queue remaining chunks
    const pendingIndices: number[] = [];
    for (let i = 0; i < this.totalChunks; i++) {
      if (!completedIndices.has(i)) {
        pendingIndices.push(i);
      }
    }

    // If all chunks already uploaded, commit directly
    if (pendingIndices.length === 0) {
      const thumbnailResult = await this.withTimeoutFallback(
        generateThumbnail(this.file),
        8000,
        { base64: '', width: 0, height: 0 }
      );
      if (this.isCancelled) throw new Error('Upload cancelled by user');
      if (this.isPaused) return { mediaId: '', paused: true, committed: false };
      try {
        await this.commitMedia(Array.from(completedChunksMap.values()), thumbnailResult.base64);
      } catch (err: any) {
        if (this.isPaused || err.message === 'Upload paused by user') {
          return { mediaId: '', paused: true, committed: false };
        }
        throw err;
      }
      await this.withTimeoutFallback(IdbService.clearUploadChunks(this.fingerprint), 4000, undefined);
      return { mediaId: this.mediaId, committed: true };
    }

    // 4. Generate thumbnail in parallel while upload starts (guarded by 8s timeout on await)
    const thumbnailPromise = this.withTimeoutFallback(
      generateThumbnail(this.file),
      8000,
      { base64: '', width: 0, height: 0 }
    );

    // 5. Worker pool execution with fail-fast error propagation
    let currentPendingIndex = 0;
    let fatalError: Error | null = null;
    const workerPromises: Promise<void>[] = [];

    const runWorker = async (workerId: number) => {
      // Stagger start by workerId * 1500ms
      if (workerId > 0) {
        await new Promise(r => setTimeout(r, workerId * 1500));
      }

      while (currentPendingIndex < pendingIndices.length) {
        if (this.isPaused || this.isCancelled || fatalError) return;

        const chunkIndex = pendingIndices[currentPendingIndex++];
        if (chunkIndex === undefined) break;

        try {
          await this.uploadSingleChunkWithBackoff(chunkIndex, (meta) => {
            completedChunksMap.set(meta.chunk_index, meta);
            uploadedBytes += meta.chunk_size;
            this.reportProgress(uploadedBytes, completedChunksMap.size);
          });
          if (this.pacingDelayMs > 0 && currentPendingIndex < pendingIndices.length && !this.isPaused && !this.isCancelled) {
            await new Promise(r => setTimeout(r, this.pacingDelayMs));
          }
        } catch (err: any) {
          if (!fatalError && !this.isPaused && !this.isCancelled) {
            fatalError = err;
            // Abort all remaining active workers immediately
            for (const ctrl of this.abortControllers.values()) {
              ctrl.abort();
            }
          }
          return;
        }
      }
    };

    const activeWorkerCount = Math.min(this.concurrency, pendingIndices.length);
    for (let w = 0; w < activeWorkerCount; w++) {
      workerPromises.push(runWorker(w));
    }

    await Promise.all(workerPromises);

    if (fatalError) {
      throw fatalError;
    }

    if (this.isCancelled) {
      await IdbService.clearUploadChunks(this.fingerprint);
      throw new Error('Upload cancelled by user');
    }

    if (this.isPaused) {
      return { mediaId: '', paused: true, committed: false };
    }

    // Verify all chunks are done
    if (completedChunksMap.size < this.totalChunks) {
      throw new Error(`Upload incomplete: ${completedChunksMap.size}/${this.totalChunks} chunks uploaded`);
    }

    // 6. Complete and commit
    const thumbnailResult = await thumbnailPromise;
    if (this.isCancelled) {
      await this.withTimeoutFallback(IdbService.clearUploadChunks(this.fingerprint), 4000, undefined);
      throw new Error('Upload cancelled by user');
    }
    if (this.isPaused) {
      return { mediaId: '', paused: true, committed: false };
    }

    const allChunksSorted = Array.from(completedChunksMap.values()).sort((a, b) => a.chunk_index - b.chunk_index);

    try {
      await this.commitMedia(allChunksSorted, thumbnailResult.base64);
    } catch (err: any) {
      if (this.isPaused || err.message === 'Upload paused by user') {
        return { mediaId: '', paused: true, committed: false };
      }
      throw err;
    }

    // Clear IndexedDB cache for this file (non-blocking timeout safeguard)
    await this.withTimeoutFallback(IdbService.clearUploadChunks(this.fingerprint), 4000, undefined);

    return { mediaId: this.mediaId, committed: true };
  }

  /**
   * Sleep that exits early if upload is paused or cancelled
   */
  private async interruptibleSleep(ms: number): Promise<void> {
    const step = 250;
    let elapsed = 0;
    while (elapsed < ms) {
      if (this.isPaused || this.isCancelled) return;
      const chunk = Math.min(step, ms - elapsed);
      await new Promise(r => setTimeout(r, chunk));
      elapsed += chunk;
    }
  }

  /**
   * Upload a single chunk with lazy slicing, 120s timeout, and HTTP 429 / 5xx / network exponential backoff (up to 4 retries)
   */
  private async uploadSingleChunkWithBackoff(
    chunkIndex: number,
    onSuccess: (meta: StoredChunkMeta) => void
  ): Promise<void> {
    const startByte = chunkIndex * this.chunkSize;
    const endByte = Math.min(this.file.size, startByte + this.chunkSize);

    let retryCount = 0;
    const maxRetries = RETRY_DELAYS_MS.length; // 4 retries

    while (retryCount <= maxRetries) {
      if (this.isPaused || this.isCancelled) return;

      const controller = new AbortController();
      this.abortControllers.set(chunkIndex, controller);
      let timedOut = false;
      const timeoutId = setTimeout(() => {
        timedOut = true;
        controller.abort();
      }, 120_000);

      try {
        // Lazily slice only when about to upload to minimize memory retention
        const chunkBlob = this.file.slice(startByte, endByte);
        const chunkFileName = `${this.file.name}.part${chunkIndex}`;

        const formData = new FormData();
        // Explicitly provide filename parameter for the Blob
        formData.append('file', chunkBlob, chunkFileName);
        formData.append('file_name', this.file.name);
        formData.append('chunk_index', String(chunkIndex));
        formData.append('total_chunks', String(this.totalChunks));
        if (this.uploadEngine === 'local') {
          formData.append('fingerprint', this.fingerprint);
        }

        const res = this.uploadEngine === 'local'
          ? await fetch(`${LOCAL_HELPER_URL}/upload-chunk`, {
              method: 'POST',
              body: formData,
              signal: controller.signal
            })
          : await ApiClient.fetchWithAuth('/api/media/chunk', {
              method: 'POST',
              body: formData,
              signal: controller.signal
            });

        clearTimeout(timeoutId);
        this.abortControllers.delete(chunkIndex);

        if (res.status === 429) {
          if (retryCount >= maxRetries) {
            throw new Error(`Chunk ${chunkIndex + 1}/${this.totalChunks} failed: HTTP 429 rate limited after ${maxRetries} retries`);
          }
          retryCount++;
          const retryHeader = res.headers.get('Retry-After');
          const parsed = retryHeader ? parseInt(retryHeader, 10) : 0;
          const headerMs = Number.isFinite(parsed) && parsed > 0 ? Math.min(parsed, 60) * 1000 : 0;
          const baseDelay = RETRY_DELAYS_MS[retryCount - 1] ?? 20000;
          const waitTime = Math.max(headerMs, baseDelay) + Math.random() * 500;
          this.onRetry?.({
            chunkIndex,
            totalChunks: this.totalChunks,
            attempt: retryCount,
            maxAttempts: maxRetries,
            delayMs: waitTime,
            reason: 'HTTP 429 Rate Limit'
          });
          await this.interruptibleSleep(waitTime);
          continue;
        }

        if (res.status === 500 || res.status === 502 || res.status === 503 || res.status === 504) {
          if (retryCount < maxRetries) {
            retryCount++;
            const waitTime = (RETRY_DELAYS_MS[retryCount - 1] ?? 20000) + Math.random() * 500;
            this.onRetry?.({
              chunkIndex,
              totalChunks: this.totalChunks,
              attempt: retryCount,
              maxAttempts: maxRetries,
              delayMs: waitTime,
              reason: `HTTP ${res.status}`
            });
            await this.interruptibleSleep(waitTime);
            continue;
          }
        }

        if (!res.ok) {
          let errorMsg = `Server error HTTP ${res.status}`;
          try {
            const errData = await res.json();
            if (errData && errData.error) {
              errorMsg = errData.error;
            }
          } catch {
            const text = await res.text().catch(() => '');
            if (text) errorMsg = text;
          }
          const err: any = new Error(errorMsg);
          err.noRetry = true;
          throw err;
        }

        const data = await res.json() as any;
        if (!data || !data.telegram_file_id) {
          throw new Error('Invalid response from chunk upload endpoint');
        }

        const chunkMeta: StoredChunkMeta = {
          chunk_index: data.chunk_index !== undefined ? data.chunk_index : chunkIndex,
          telegram_file_id: data.telegram_file_id,
          telegram_message_id: data.telegram_message_id || 0,
          chunk_size: data.chunk_size || (endByte - startByte)
        };

        // Persist chunk to IndexedDB (with timeout safeguard so IDB never deadlocks)
        await this.withTimeoutFallback(IdbService.saveUploadChunk(this.fingerprint, chunkMeta), 4000, undefined);
        onSuccess(chunkMeta);
        return;
      } catch (err: any) {
        clearTimeout(timeoutId);
        this.abortControllers.delete(chunkIndex);
        if (err.name === 'AbortError' && !timedOut) return;
        if (this.isPaused || this.isCancelled) return;

        const message = timedOut ? 'Chunk upload timed out after 120s' : (err.message || 'Network error');
        if (err.noRetry || retryCount >= maxRetries) {
          throw new Error(`Chunk ${chunkIndex + 1}/${this.totalChunks} failed: ${message}`);
        }

        retryCount++;
        const waitTime = (RETRY_DELAYS_MS[retryCount - 1] ?? 20000) + Math.random() * 500;
        this.onRetry?.({
          chunkIndex,
          totalChunks: this.totalChunks,
          attempt: retryCount,
          maxAttempts: maxRetries,
          delayMs: waitTime,
          reason: timedOut ? 'Timeout' : 'Network error'
        });
        await this.interruptibleSleep(waitTime);
      }
    }
  }

  private async commitMedia(chunks: StoredChunkMeta[], thumbnailBase64?: string): Promise<void> {
    const controller = new AbortController();
    this.commitAbortController = controller;
    let timedOut = false;
    const timeoutId = setTimeout(() => {
      timedOut = true;
      controller.abort();
    }, 30_000);

    try {
      const res = await ApiClient.fetchWithAuth('/api/media/complete', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        signal: controller.signal,
        body: JSON.stringify({
          id: this.mediaId,
          album_id: this.albumId,
          folder_id: this.inDrive ? this.folderId : null,
          in_drive: this.inDrive ? 1 : 0,
          is_document: this.isDocument ? 1 : 0,
          folder_name: this.inDrive ? undefined : (this.albumId ? undefined : 'Manual Uploads'),
          file_name: this.file.name,
          mime_type: this.file.type || 'application/octet-stream',
          file_size: this.file.size,
          taken_at: this.file.lastModified || Date.now(),
          thumbnail_base64: thumbnailBase64 || null,
          uploaded_by: this.uploadedBy,
          chunks
        })
      });

      if (!res.ok) {
        let errorMsg = `Complete failed (HTTP ${res.status})`;
        try {
          const err = await res.json();
          if (err && err.error) errorMsg = err.error;
        } catch {}
        throw new Error(errorMsg);
      }

      const data = await res.json().catch(() => null) as any;
      if (!data || data.success === false) {
        throw new Error(data?.error || 'Complete endpoint did not confirm success');
      }
    } catch (err: any) {
      if (err.name === 'AbortError') {
        if (timedOut) {
          throw new Error('Finalizing media commit timed out after 30s');
        }
        if (this.isPaused) {
          throw new Error('Upload paused by user');
        }
        throw new Error('Upload cancelled by user');
      }
      throw err;
    } finally {
      clearTimeout(timeoutId);
      if (this.commitAbortController === controller) {
        this.commitAbortController = null;
      }
    }
  }

  private reportProgress(currentBytes: number, completedCount: number): void {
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

    const percentage = Math.min(100, Math.round((currentBytes / this.file.size) * 100));

    this.onProgress({
      progressBytes: currentBytes,
      totalBytes: this.file.size,
      speedBytesPerSec,
      completedChunks: completedCount,
      totalChunks: this.totalChunks,
      percentage
    });
  }

  pause(): void {
    this.isPaused = true;
    if (this.commitAbortController) {
      this.commitAbortController.abort();
      this.commitAbortController = null;
    }
    for (const ctrl of this.abortControllers.values()) {
      ctrl.abort();
    }
    this.abortControllers.clear();
  }

  cancel(): void {
    this.isCancelled = true;
    if (this.commitAbortController) {
      this.commitAbortController.abort();
      this.commitAbortController = null;
    }
    for (const ctrl of this.abortControllers.values()) {
      ctrl.abort();
    }
    this.abortControllers.clear();
  }
}
