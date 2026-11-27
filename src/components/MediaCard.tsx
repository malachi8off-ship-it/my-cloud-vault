import React, { useState, useEffect, useRef } from 'react';
import { Play, Layers, Film, User, FileText } from 'lucide-react';
import { MediaItem } from '../types';
import { ApiClient } from '../services/api';
import { enqueuePhotoBackfill } from '../services/backfill';

interface MediaCardProps {
  media: MediaItem;
  onClick: () => void;
  selected?: boolean;
  onSelect?: () => void;
  selectionMode?: boolean;
}

function formatBytes(bytes: number, decimals = 1): string {
  if (bytes === 0) return '0 B';
  const k = 1024;
  const dm = decimals < 0 ? 0 : decimals;
  const sizes = ['B', 'KB', 'MB', 'GB', 'TB'];
  const i = Math.floor(Math.log(bytes) / Math.log(k));
  return parseFloat((bytes / Math.pow(k, i)).toFixed(dm)) + ' ' + sizes[i];
}

function getFileExtension(fileName: string): string {
  const parts = fileName.split('.');
  if (parts.length < 2) return '';
  return parts.pop()?.toUpperCase().slice(0, 5) || '';
}

export const MediaCard: React.FC<MediaCardProps> = ({
  media,
  onClick,
  selected = false,
  onSelect,
  selectionMode = false
}) => {
  const isVideo = media.mime_type.toLowerCase().startsWith('video/');
  const isImage = media.mime_type.toLowerCase().startsWith('image/');
  const uploaderName = media.uploaded_by || 'Malachi';
  const hasStoredThumb = Boolean(media.thumbnail_base64 || media.has_thumbnail);

  const [backfilledThumb, setBackfilledThumb] = useState<string | null>(media.thumbnail_base64 || null);
  const [thumbLoadFailed, setThumbLoadFailed] = useState(false);
  const cardRef = useRef<HTMLDivElement>(null);

  const thumbUrl = backfilledThumb
    ? backfilledThumb
    : hasStoredThumb && !thumbLoadFailed
      ? ApiClient.getAuthenticatedUrl(`/api/media/${media.id}/thumb`)
      : null;

  // Lazy viewport-only backfill ONLY for single-chunk photos with missing thumbnail
  useEffect(() => {
    if (thumbUrl || !isImage || media.is_chunked !== 0) return;

    const el = cardRef.current;
    if (!el) return;

    let cancelled = false;
    const observer = new IntersectionObserver(
      (entries) => {
        if (entries[0].isIntersecting) {
          observer.disconnect();
          enqueuePhotoBackfill(media).then((b64) => {
            if (!cancelled && b64) {
              setBackfilledThumb(b64);
            }
          });
        }
      },
      { rootMargin: '150px' }
    );

    observer.observe(el);
    return () => {
      cancelled = true;
      observer.disconnect();
    };
  }, [media, thumbUrl, isImage]);

  const ext = getFileExtension(media.file_name);

  return (
    <div
      ref={cardRef}
      onClick={selectionMode ? onSelect : onClick}
      className={`group relative aspect-square overflow-hidden rounded-xl bg-vault-900 border cursor-pointer select-none transition-all duration-200 ${
        selected
          ? 'border-blue-500 ring-2 ring-blue-500/50 scale-[0.98]'
          : 'border-vault-800/60 hover:border-vault-700 hover:shadow-lg'
      }`}
    >
      {/* Thumbnail or Styled Placeholder */}
      {thumbUrl ? (
        <img
          src={thumbUrl}
          alt={media.file_name}
          loading="lazy"
          decoding="async"
          onError={() => setThumbLoadFailed(true)}
          className="h-full w-full object-cover transition-transform duration-300 group-hover:scale-105"
        />
      ) : (
        <div className="flex h-full w-full flex-col items-center justify-center bg-gradient-to-br from-vault-850 to-vault-950 text-slate-400 p-3 text-center">
          <div className={`mb-1.5 flex h-10 w-10 items-center justify-center rounded-xl border ${
            isVideo
              ? 'bg-blue-500/10 border-blue-500/25 text-blue-400'
              : 'bg-slate-800/60 border-slate-700/50 text-slate-400'
          }`}>
            {isVideo ? <Film className="h-5 w-5" /> : <FileText className="h-5 w-5" />}
          </div>
          {ext && (
            <span className="rounded bg-black/40 px-1.5 py-0.5 text-[10px] font-bold tracking-wider text-slate-300">
              {ext}
            </span>
          )}
        </div>
      )}

      {/* Gradient overlay for bottom badges */}
      <div className="absolute inset-0 bg-gradient-to-t from-black/80 via-transparent to-transparent opacity-60 group-hover:opacity-85 transition-opacity" />

      {/* Top Left Badges: Video indicator + Uploader Pill */}
      <div className="absolute left-2 top-2 flex flex-col gap-1 items-start">
        {isVideo && (
          <div className="flex items-center gap-1 rounded-md bg-black/60 backdrop-blur-md px-1.5 py-0.5 text-[10px] font-semibold text-white">
            <Play className="h-3 w-3 fill-white" />
            <span>VIDEO</span>
          </div>
        )}
        <div className="flex items-center gap-1 rounded-md bg-vault-950/75 border border-vault-700/60 backdrop-blur-md px-1.5 py-0.5 text-[10px] font-medium text-slate-200 shadow-sm">
          <User className="h-2.5 w-2.5 text-blue-400" />
          <span className="truncate max-w-[80px]">{uploaderName}</span>
        </div>
      </div>

      {/* Chunked Indicator (For Files > 19 MB) */}
      {media.is_chunked === 1 && (
        <div className="absolute right-2 top-2 flex items-center gap-1 rounded-md bg-blue-600/80 backdrop-blur-md px-1.5 py-0.5 text-[10px] font-medium text-white shadow-sm">
          <Layers className="h-3 w-3" />
          <span>{media.total_chunks} parts</span>
        </div>
      )}

      {/* Bottom Info: File size and name */}
      <div className="absolute bottom-1.5 left-2 right-2 flex items-center justify-between text-[11px] text-slate-300">
        <span className="truncate pr-1 font-medium">{media.file_name}</span>
        <span className="shrink-0 text-slate-400 text-[10px]">{formatBytes(media.file_size)}</span>
      </div>

      {/* Selection checkbox */}
      {selectionMode && (
        <div
          onClick={(e) => {
            e.stopPropagation();
            onSelect?.();
          }}
          className={`absolute left-2 bottom-7 flex h-5 w-5 items-center justify-center rounded-full border transition-all ${
            selected
              ? 'border-blue-500 bg-blue-600 text-white shadow-md'
              : 'border-white/60 bg-black/40 text-transparent hover:border-white'
          }`}
        >
          <div className="h-2 w-2 rounded-full bg-white" />
        </div>
      )}
    </div>
  );
};
