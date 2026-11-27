import { ApiClient } from './api';
import { MediaItem } from '../types';

// Rate-limited background backfill queue (max 2 concurrent requests)
const MAX_CONCURRENT_BACKFILLS = 2;
let activeBackfills = 0;

interface QueueTask {
  media: MediaItem;
  resolve: (result: string | null) => void;
}

const taskQueue: QueueTask[] = [];
const inFlightOrQueued = new Set<string>();
const resolvedCache = new Map<string, string>();

function processQueue() {
  while (activeBackfills < MAX_CONCURRENT_BACKFILLS && taskQueue.length > 0) {
    const task = taskQueue.shift()!;
    activeBackfills++;
    runBackfill(task.media)
      .then(res => task.resolve(res))
      .catch(() => task.resolve(null))
      .finally(() => {
        activeBackfills--;
        processQueue();
      });
  }
}

/**
 * Enqueues a single-chunk photo (is_chunked === 0 and image/*) for rate-limited thumbnail generation.
 * Never downloads videos or multi-chunk files during gallery scroll.
 */
export function enqueuePhotoBackfill(media: MediaItem): Promise<string | null> {
  if (media.thumbnail_base64) {
    return Promise.resolve(media.thumbnail_base64);
  }
  if (resolvedCache.has(media.id)) {
    return Promise.resolve(resolvedCache.get(media.id)!);
  }

  const isImage = media.mime_type.toLowerCase().startsWith('image/');
  if (!isImage || media.is_chunked !== 0) {
    return Promise.resolve(null);
  }

  if (inFlightOrQueued.has(media.id)) {
    return Promise.resolve(null);
  }

  inFlightOrQueued.add(media.id);

  return new Promise((resolve) => {
    taskQueue.push({ media, resolve });
    processQueue();
  });
}

async function runBackfill(media: MediaItem): Promise<string | null> {
  try {
    const chunkUrl = ApiClient.getFullUrl(`/api/media/${media.id}/chunk/0`);
    const token = await ApiClient.getToken();

    const res = await fetch(chunkUrl, {
      headers: token ? { Authorization: `Bearer ${token}` } : {},
      credentials: 'include'
    });
    if (!res.ok) return null;

    const blob = await res.blob();
    const objectUrl = URL.createObjectURL(blob);

    const base64 = await new Promise<string | null>((resolve) => {
      const img = new Image();
      img.onload = () => {
        URL.revokeObjectURL(objectUrl);
        const maxWidth = 200;
        let width = img.naturalWidth || img.width;
        let height = img.naturalHeight || img.height;

        if (width > maxWidth) {
          height = Math.round((height * maxWidth) / width);
          width = maxWidth;
        }

        const canvas = document.createElement('canvas');
        canvas.width = Math.max(1, width);
        canvas.height = Math.max(1, height);

        const ctx = canvas.getContext('2d');
        if (!ctx) {
          resolve(null);
          return;
        }

        ctx.drawImage(img, 0, 0, width, height);
        const dataUrl = canvas.toDataURL('image/jpeg', 0.6);
        resolve(dataUrl);
      };

      img.onerror = () => {
        URL.revokeObjectURL(objectUrl);
        resolve(null);
      };

      img.src = objectUrl;
    });

    if (base64 && base64.startsWith('data:image/')) {
      await ApiClient.fetchWithAuth(`/api/media/${media.id}/thumbnail`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ thumbnail_base64: base64 })
      }).catch(() => {});

      media.thumbnail_base64 = base64;
      media.has_thumbnail = 1;
      resolvedCache.set(media.id, base64);
      return base64;
    }
  } catch (err) {
    console.warn(`Backfill failed for photo ${media.id}:`, err);
  } finally {
    inFlightOrQueued.delete(media.id);
  }

  return null;
}
