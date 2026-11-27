import { ApiClient } from './api';
import { MediaItem } from '../types';

// In-flight backfill tracker to prevent duplicate requests
const inFlightBackfills = new Set<string>();

/**
 * Generates a thumbnail for a media item using its first chunk stream
 * and saves it back to D1 via POST /api/media/[id]/thumbnail
 */
export async function backfillThumbnail(media: MediaItem): Promise<string | null> {
  if (media.thumbnail_base64 || inFlightBackfills.has(media.id)) {
    return media.thumbnail_base64 || null;
  }

  inFlightBackfills.add(media.id);

  try {
    const isVideo = media.mime_type.toLowerCase().startsWith('video/');
    const chunkUrl = ApiClient.getFullUrl(`/api/media/${media.id}/chunk/0`);

    // Fetch token for authenticated chunk access if needed
    const token = await ApiClient.getToken();

    const base64 = await new Promise<string | null>(async (resolve) => {
      try {
        if (!isVideo) {
          // For images, load into an Image element with credentials/token
          const res = await fetch(chunkUrl, {
            headers: token ? { Authorization: `Bearer ${token}` } : {}
          });
          if (!res.ok) {
            resolve(null);
            return;
          }
          const blob = await res.blob();
          const objectUrl = URL.createObjectURL(blob);

          const img = new Image();
          img.onload = () => {
            URL.revokeObjectURL(objectUrl);
            const maxWidth = 240;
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
            const dataUrl = canvas.toDataURL('image/jpeg', 0.65);
            resolve(dataUrl);
          };

          img.onerror = () => {
            URL.revokeObjectURL(objectUrl);
            resolve(null);
          };

          img.src = objectUrl;
        } else {
          // For videos, fetch a small partial buffer or blob and capture a frame
          const res = await fetch(chunkUrl, {
            headers: token ? { Authorization: `Bearer ${token}` } : {}
          });
          if (!res.ok) {
            resolve(null);
            return;
          }
          const blob = await res.blob();
          const objectUrl = URL.createObjectURL(blob);

          const video = document.createElement('video');
          video.preload = 'metadata';
          video.muted = true;
          video.playsInline = true;

          let done = false;
          const finish = (result: string | null) => {
            if (done) return;
            done = true;
            URL.revokeObjectURL(objectUrl);
            video.removeAttribute('src');
            video.load();
            resolve(result);
          };

          const timeout = setTimeout(() => finish(null), 5000);

          const capture = () => {
            clearTimeout(timeout);
            try {
              const maxWidth = 240;
              let width = video.videoWidth || 240;
              let height = video.videoHeight || 160;

              if (width > maxWidth) {
                height = Math.round((height * maxWidth) / width);
                width = maxWidth;
              }

              const canvas = document.createElement('canvas');
              canvas.width = Math.max(1, width);
              canvas.height = Math.max(1, height);

              const ctx = canvas.getContext('2d');
              if (!ctx) {
                finish(null);
                return;
              }

              ctx.drawImage(video, 0, 0, width, height);
              const dataUrl = canvas.toDataURL('image/jpeg', 0.65);
              finish(dataUrl);
            } catch {
              finish(null);
            }
          };

          video.onseeked = capture;
          video.onloadeddata = () => {
            const duration = video.duration || 0;
            let targetTime = 1.0;
            if (duration > 0 && duration <= 1.0) {
              targetTime = Math.max(0.05, duration * 0.25);
            }
            try {
              video.currentTime = targetTime;
            } catch {
              try {
                video.currentTime = 0.1;
              } catch {
                capture();
              }
            }
          };

          video.onerror = () => {
            clearTimeout(timeout);
            finish(null);
          };

          video.src = objectUrl;
        }
      } catch {
        resolve(null);
      }
    });

    if (base64 && base64.startsWith('data:image/')) {
      // Post back to D1 backend
      await ApiClient.fetchWithAuth(`/api/media/${media.id}/thumbnail`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ thumbnail_base64: base64 })
      }).catch(() => {});

      media.thumbnail_base64 = base64;
      return base64;
    }
  } catch (err) {
    console.warn(`Backfill failed for media ${media.id}:`, err);
  } finally {
    inFlightBackfills.delete(media.id);
  }

  return null;
}
