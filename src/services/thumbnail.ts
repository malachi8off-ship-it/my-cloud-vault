// Browser Thumbnail Generator via HTML5 Canvas (JPEG / WebP downscaled to max 240px width)

export interface ThumbnailResult {
  base64: string;
  width: number;
  height: number;
  duration?: number;
}

export async function generateThumbnail(file: File): Promise<ThumbnailResult> {
  const mime = file.type.toLowerCase();

  if (mime.startsWith('image/')) {
    return generateImageThumbnail(file);
  } else if (mime.startsWith('video/')) {
    return generateVideoThumbnail(file);
  }

  // Fallback placeholder
  return {
    base64: '',
    width: 0,
    height: 0
  };
}

async function generateImageThumbnail(file: File): Promise<ThumbnailResult> {
  const maxWidth = 240;

  // Try modern createImageBitmap first for better performance and memory efficiency
  if (typeof createImageBitmap === 'function') {
    try {
      const bitmap = await createImageBitmap(file);
      let width = bitmap.width;
      let height = bitmap.height;

      if (width > maxWidth) {
        height = Math.round((height * maxWidth) / width);
        width = maxWidth;
      }

      const canvas = document.createElement('canvas');
      canvas.width = Math.max(1, width);
      canvas.height = Math.max(1, height);

      const ctx = canvas.getContext('2d');
      if (ctx) {
        ctx.drawImage(bitmap, 0, 0, width, height);
        bitmap.close();

        // image/jpeg at quality 0.65 as specified
        let base64 = canvas.toDataURL('image/jpeg', 0.65);
        if (!base64 || base64 === 'data:,') {
          base64 = canvas.toDataURL('image/webp', 0.65);
        }
        return { base64, width, height };
      }
      bitmap.close();
    } catch (e) {
      // Fall back to Image element
    }
  }

  return new Promise((resolve) => {
    const img = new Image();
    const objectUrl = URL.createObjectURL(file);

    img.onload = () => {
      URL.revokeObjectURL(objectUrl);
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
        resolve({ base64: '', width, height });
        return;
      }

      ctx.drawImage(img, 0, 0, width, height);

      let base64 = canvas.toDataURL('image/jpeg', 0.65);
      if (!base64 || base64 === 'data:,') {
        base64 = canvas.toDataURL('image/webp', 0.65);
      }

      resolve({ base64, width, height });
    };

    img.onerror = () => {
      URL.revokeObjectURL(objectUrl);
      resolve({ base64: '', width: 0, height: 0 });
    };

    img.src = objectUrl;
  });
}

async function generateVideoThumbnail(file: File): Promise<ThumbnailResult> {
  return new Promise((resolve) => {
    const video = document.createElement('video');
    const objectUrl = URL.createObjectURL(file);
    video.preload = 'metadata';
    video.muted = true;
    video.playsInline = true;
    (video as any).crossOrigin = 'anonymous';

    let resolved = false;
    const maxWidth = 240;

    const cleanup = () => {
      URL.revokeObjectURL(objectUrl);
      video.removeAttribute('src');
      video.load();
    };

    const finish = (result: ThumbnailResult) => {
      if (resolved) return;
      resolved = true;
      cleanup();
      resolve(result);
    };

    const captureFrame = () => {
      try {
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
          finish({ base64: '', width, height, duration: video.duration || 0 });
          return;
        }

        ctx.drawImage(video, 0, 0, width, height);
        let base64 = canvas.toDataURL('image/jpeg', 0.65);
        if (!base64 || base64 === 'data:,') {
          base64 = canvas.toDataURL('image/webp', 0.65);
        }

        finish({
          base64,
          width,
          height,
          duration: video.duration || 0
        });
      } catch (err) {
        finish({ base64: '', width: 0, height: 0, duration: video.duration || 0 });
      }
    };

    // Timeout fallback after 6s in case video hangs
    const timeoutTimer = setTimeout(() => {
      if (!resolved) {
        captureFrame();
      }
    }, 6000);

    let triedFallback = false;

    video.onseeked = () => {
      clearTimeout(timeoutTimer);
      captureFrame();
    };

    video.onloadeddata = () => {
      // Seek to 1.0s or fallback seek to 0.1s if 1.0s fails / duration is short
      const duration = video.duration || 0;
      let targetTime = 1.0;
      if (duration > 0 && duration <= 1.0) {
        targetTime = Math.max(0.05, duration * 0.25);
      }
      try {
        video.currentTime = targetTime;
      } catch (e) {
        if (!triedFallback) {
          triedFallback = true;
          try {
            video.currentTime = 0.1;
          } catch (_) {
            captureFrame();
          }
        }
      }
    };

    video.onerror = () => {
      clearTimeout(timeoutTimer);
      if (!triedFallback) {
        triedFallback = true;
        try {
          video.currentTime = 0.1;
          return;
        } catch (_) {}
      }
      finish({ base64: '', width: 0, height: 0 });
    };

    video.src = objectUrl;
  });
}
