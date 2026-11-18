// Browser Thumbnail Generator via HTML5 Canvas (WebP ~10-15 KB)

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
  return new Promise((resolve) => {
    const img = new Image();
    const objectUrl = URL.createObjectURL(file);

    img.onload = () => {
      URL.revokeObjectURL(objectUrl);
      const maxWidth = 320;
      let width = img.width;
      let height = img.height;

      if (width > maxWidth) {
        height = Math.round((height * maxWidth) / width);
        width = maxWidth;
      }

      const canvas = document.createElement('canvas');
      canvas.width = width;
      canvas.height = height;

      const ctx = canvas.getContext('2d');
      if (!ctx) {
        resolve({ base64: '', width, height });
        return;
      }

      ctx.drawImage(img, 0, 0, width, height);

      // WebP with 0.75 quality for ~10-15 KB size
      let base64 = canvas.toDataURL('image/webp', 0.75);
      if (!base64.startsWith('data:image/webp')) {
        // Fallback to JPEG if browser doesn't support WebP canvas export
        base64 = canvas.toDataURL('image/jpeg', 0.75);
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

    let seeked = false;

    video.onloadedmetadata = () => {
      // Seek to 0.5s or 10% of video
      const targetTime = Math.min(0.5, video.duration > 0 ? video.duration / 2 : 0);
      video.currentTime = targetTime;
    };

    video.onseeked = () => {
      if (seeked) return;
      seeked = true;

      const maxWidth = 320;
      let width = video.videoWidth || 320;
      let height = video.videoHeight || 240;

      if (width > maxWidth) {
        height = Math.round((height * maxWidth) / width);
        width = maxWidth;
      }

      const canvas = document.createElement('canvas');
      canvas.width = width;
      canvas.height = height;

      const ctx = canvas.getContext('2d');
      if (!ctx) {
        URL.revokeObjectURL(objectUrl);
        resolve({ base64: '', width, height, duration: video.duration });
        return;
      }

      ctx.drawImage(video, 0, 0, width, height);
      let base64 = canvas.toDataURL('image/webp', 0.75);
      if (!base64.startsWith('data:image/webp')) {
        base64 = canvas.toDataURL('image/jpeg', 0.75);
      }

      URL.revokeObjectURL(objectUrl);
      resolve({
        base64,
        width,
        height,
        duration: video.duration || 0
      });
    };

    video.onerror = () => {
      URL.revokeObjectURL(objectUrl);
      resolve({ base64: '', width: 0, height: 0 });
    };

    video.src = objectUrl;
  });
}
