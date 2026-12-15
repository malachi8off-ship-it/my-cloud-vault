import React, { useState, useEffect, useCallback, useRef } from 'react';
import {
  X,
  Download,
  Share2,
  Trash2,
  ChevronLeft,
  ChevronRight,
  Info,
  Calendar,
  HardDrive,
  Layers,
  FolderPlus,
  User
} from 'lucide-react';
import { MediaItem, Album } from '../types';
import { ApiClient } from '../services/api';
import { useTransfer } from '../hooks/useTransfer';
import { enqueuePhotoBackfill } from '../services/backfill';

interface LightboxProps {
  media: MediaItem | null;
  allMedia: MediaItem[];
  albums: Album[];
  onClose: () => void;
  onOpenShare: (media: MediaItem) => void;
  onDeleteMedia: (id: string) => Promise<void>;
  onUpdateMediaAlbum: (mediaId: string, albumId: string | null) => Promise<void>;
}

function formatBytes(bytes: number, decimals = 2): string {
  if (bytes === 0) return '0 B';
  const k = 1024;
  const dm = decimals < 0 ? 0 : decimals;
  const sizes = ['B', 'KB', 'MB', 'GB', 'TB'];
  const i = Math.floor(Math.log(bytes) / Math.log(k));
  return parseFloat((bytes / Math.pow(k, i)).toFixed(dm)) + ' ' + sizes[i];
}

export const Lightbox: React.FC<LightboxProps> = ({
  media,
  allMedia,
  albums,
  onClose,
  onOpenShare,
  onDeleteMedia,
  onUpdateMediaAlbum
}) => {
  const [currentMedia, setCurrentMedia] = useState<MediaItem | null>(media);
  const [showInfo, setShowInfo] = useState(false);
  const [showDeleteConfirm, setShowDeleteConfirm] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [showAlbumMenu, setShowAlbumMenu] = useState(false);
  const [authToken, setAuthToken] = useState<string | null>(() => ApiClient.getSyncToken());
  const videoRef = useRef<HTMLVideoElement | null>(null);

  const { startDownload } = useTransfer();

  const stopVideoPlayback = useCallback(() => {
    const video = videoRef.current;
    if (video) {
      video.pause();
      video.removeAttribute('src');
      video.load();
    }
  }, []);

  const handleClose = useCallback(() => {
    stopVideoPlayback();
    onClose();
  }, [stopVideoPlayback, onClose]);

  useEffect(() => {
    if (!authToken) {
      ApiClient.getToken().then((t) => {
        if (t) setAuthToken(t);
      });
    }
  }, [authToken]);

  useEffect(() => {
    setCurrentMedia(media);
    if (media && !media.thumbnail_base64 && !media.has_thumbnail && media.is_chunked === 0 && media.mime_type.toLowerCase().startsWith('image/')) {
      enqueuePhotoBackfill(media).then((b64) => {
        if (b64) {
          setCurrentMedia(prev => prev && prev.id === media.id ? { ...prev, thumbnail_base64: b64, has_thumbnail: 1 } : prev);
        }
      });
    }
  }, [media]);

  useEffect(() => {
    return () => {
      stopVideoPlayback();
    };
  }, [currentMedia?.id, stopVideoPlayback]);

  const currentIndex = allMedia.findIndex(m => m.id === currentMedia?.id);
  const hasPrev = currentIndex > 0;
  const hasNext = currentIndex < allMedia.length - 1;

  const handlePrev = useCallback(() => {
    if (hasPrev) {
      stopVideoPlayback();
      setCurrentMedia(allMedia[currentIndex - 1]);
    }
  }, [hasPrev, currentIndex, allMedia, stopVideoPlayback]);

  const handleNext = useCallback(() => {
    if (hasNext) {
      stopVideoPlayback();
      setCurrentMedia(allMedia[currentIndex + 1]);
    }
  }, [hasNext, currentIndex, allMedia, stopVideoPlayback]);

  // Keyboard navigation
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') handleClose();
      if (e.key === 'ArrowLeft') handlePrev();
      if (e.key === 'ArrowRight') handleNext();
    };

    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [handleClose, handlePrev, handleNext]);

  if (!currentMedia) return null;

  const isVideo = currentMedia.mime_type.toLowerCase().startsWith('video/');
  // Direct chunk stream for single-chunk images
  const firstChunkUrl = ApiClient.getAuthenticatedUrl(`/api/media/${currentMedia.id}/chunk/0`);
  // HTTP 206 byte-range stream for all videos (single-chunk and multi-chunk)
  const streamBase = ApiClient.getFullUrl(`/api/media/${currentMedia.id}/stream`);
  const streamUrl = authToken
    ? `${streamBase}?token=${encodeURIComponent(authToken)}`
    : ApiClient.getAuthenticatedUrl(`/api/media/${currentMedia.id}/stream`);

  const handleDelete = async () => {
    setDeleting(true);
    try {
      await onDeleteMedia(currentMedia.id);
      setShowDeleteConfirm(false);
      onClose();
    } finally {
      setDeleting(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/95 backdrop-blur-md select-none">
      {/* Top action bar */}
      <div className="absolute top-0 left-0 right-0 z-10 flex items-center justify-between p-4 bg-gradient-to-b from-black/80 via-black/40 to-transparent">
        <div className="flex items-center gap-3 text-white">
          <button
            onClick={handleClose}
            className="flex h-10 w-10 items-center justify-center rounded-full bg-white/10 hover:bg-white/20 active:scale-95 transition-all"
          >
            <X className="h-5 w-5" />
          </button>
          <div className="hidden sm:block">
            <div className="flex items-center gap-2">
              <h3 className="text-sm font-semibold truncate max-w-xs md:max-w-md">{currentMedia.file_name}</h3>
              <span className="flex items-center gap-1 rounded-md bg-white/10 px-2 py-0.5 text-[10px] font-medium text-blue-300">
                <User className="h-2.5 w-2.5" />
                {currentMedia.uploaded_by || 'Malachi'}
              </span>
            </div>
            <span className="text-xs text-slate-400">
              {currentIndex + 1} of {allMedia.length}
            </span>
          </div>
        </div>

        <div className="flex items-center gap-2">
          {/* Download button */}
          <button
            onClick={() => startDownload(currentMedia)}
            className="flex h-10 w-10 items-center justify-center rounded-full bg-white/10 hover:bg-white/20 text-white transition-colors"
            title="Download File"
          >
            <Download className="h-5 w-5" />
          </button>

          {/* Share button */}
          <button
            onClick={() => onOpenShare(currentMedia)}
            className="flex h-10 w-10 items-center justify-center rounded-full bg-white/10 hover:bg-white/20 text-white transition-colors"
            title="Create Share Link"
          >
            <Share2 className="h-5 w-5" />
          </button>

          {/* Add to Album */}
          <div className="relative">
            <button
              onClick={() => setShowAlbumMenu(!showAlbumMenu)}
              className="flex h-10 w-10 items-center justify-center rounded-full bg-white/10 hover:bg-white/20 text-white transition-colors"
              title="Add to Album"
            >
              <FolderPlus className="h-5 w-5" />
            </button>

            {showAlbumMenu && (
              <div className="absolute right-0 mt-2 w-48 rounded-xl bg-vault-900 border border-vault-800 p-2 shadow-2xl z-20">
                <span className="block px-2 py-1 text-[11px] font-semibold text-slate-400 uppercase">
                  Move to Album
                </span>
                <button
                  onClick={async () => {
                    await onUpdateMediaAlbum(currentMedia.id, null);
                    setShowAlbumMenu(false);
                  }}
                  className={`w-full text-left rounded-lg px-2 py-1.5 text-xs transition-colors ${
                    !currentMedia.album_id ? 'bg-blue-600/20 text-blue-400' : 'text-slate-300 hover:bg-vault-800'
                  }`}
                >
                  None (Camera Roll)
                </button>
                {albums.map(a => (
                  <button
                    key={a.id}
                    onClick={async () => {
                      await onUpdateMediaAlbum(currentMedia.id, a.id);
                      setShowAlbumMenu(false);
                    }}
                    className={`w-full text-left rounded-lg px-2 py-1.5 text-xs truncate transition-colors ${
                      currentMedia.album_id === a.id ? 'bg-blue-600/20 text-blue-400' : 'text-slate-300 hover:bg-vault-800'
                    }`}
                  >
                    {a.name}
                  </button>
                ))}
              </div>
            )}
          </div>

          {/* Info toggle */}
          <button
            onClick={() => setShowInfo(!showInfo)}
            className={`flex h-10 w-10 items-center justify-center rounded-full transition-colors ${
              showInfo ? 'bg-blue-600 text-white' : 'bg-white/10 hover:bg-white/20 text-white'
            }`}
            title="Metadata Info"
          >
            <Info className="h-5 w-5" />
          </button>

          {/* Delete button */}
          <button
            onClick={() => setShowDeleteConfirm(true)}
            className="flex h-10 w-10 items-center justify-center rounded-full bg-white/10 hover:bg-red-500/30 text-white hover:text-red-400 transition-colors"
            title="Delete from Vault & Telegram"
          >
            <Trash2 className="h-5 w-5" />
          </button>
        </div>
      </div>

      {/* Main media display */}
      <div className="relative flex h-full w-full items-center justify-center p-4">
        {isVideo ? (
          <div className="relative max-h-[85vh] max-w-[90vw] flex flex-col items-center justify-center gap-3">
            <video
              ref={videoRef}
              key={currentMedia.id}
              src={streamUrl}
              poster={currentMedia.thumbnail_base64 || undefined}
              controls
              autoPlay
              playsInline
              preload="metadata"
              className="max-h-[75vh] max-w-[90vw] rounded-xl object-contain shadow-2xl bg-black"
            />
            <button
              onClick={() => startDownload(currentMedia)}
              className="flex items-center gap-2 rounded-xl bg-white/10 hover:bg-white/20 border border-white/15 px-4 py-2 text-xs font-medium text-white backdrop-blur-md transition-all"
            >
              <Download className="h-3.5 w-3.5" />
              <span>Download to Device ({formatBytes(currentMedia.file_size)})</span>
            </button>
          </div>
        ) : (
          <img
            src={currentMedia.is_chunked === 0 ? firstChunkUrl : (currentMedia.thumbnail_base64 || firstChunkUrl)}
            alt={currentMedia.file_name}
            className="max-h-[85vh] max-w-[90vw] rounded-xl object-contain shadow-2xl"
          />
        )}

        {/* Prev / Next Chevrons */}
        {hasPrev && (
          <button
            onClick={handlePrev}
            className="absolute left-4 top-1/2 -translate-y-1/2 flex h-12 w-12 items-center justify-center rounded-full bg-black/60 hover:bg-black/90 text-white border border-white/10 backdrop-blur-md transition-all active:scale-95"
          >
            <ChevronLeft className="h-6 w-6" />
          </button>
        )}
        {hasNext && (
          <button
            onClick={handleNext}
            className="absolute right-4 top-1/2 -translate-y-1/2 flex h-12 w-12 items-center justify-center rounded-full bg-black/60 hover:bg-black/90 text-white border border-white/10 backdrop-blur-md transition-all active:scale-95"
          >
            <ChevronRight className="h-6 w-6" />
          </button>
        )}
      </div>

      {/* Info Sidebar Drawer */}
      {showInfo && (
        <div className="absolute right-0 top-0 bottom-0 z-30 w-80 bg-vault-950/95 border-l border-vault-800 p-6 backdrop-blur-lg overflow-y-auto shadow-2xl">
          <div className="flex items-center justify-between pb-4 border-b border-vault-850">
            <h3 className="font-semibold text-white">Media Details</h3>
            <button onClick={() => setShowInfo(false)} className="text-slate-400 hover:text-white">
              <X className="h-5 w-5" />
            </button>
          </div>

          <div className="mt-6 space-y-4 text-xs">
            <div>
              <span className="text-slate-400 block mb-1">File Name</span>
              <p className="font-mono text-slate-200 break-words">{currentMedia.file_name}</p>
            </div>

            <div className="flex items-center gap-2">
              <HardDrive className="h-4 w-4 text-blue-400 shrink-0" />
              <div>
                <span className="text-slate-400 block">File Size</span>
                <span className="font-medium text-slate-200">{formatBytes(currentMedia.file_size)}</span>
              </div>
            </div>

            <div className="flex items-center gap-2">
              <User className="h-4 w-4 text-amber-400 shrink-0" />
              <div>
                <span className="text-slate-400 block">Uploaded By</span>
                <span className="font-medium text-slate-200">
                  {currentMedia.uploaded_by || 'Malachi'}
                </span>
              </div>
            </div>

            <div className="flex items-center gap-2">
              <Calendar className="h-4 w-4 text-emerald-400 shrink-0" />
              <div>
                <span className="text-slate-400 block">Date Taken</span>
                <span className="font-medium text-slate-200">
                  {new Date(currentMedia.taken_at).toLocaleString()}
                </span>
              </div>
            </div>

            <div className="flex items-center gap-2">
              <Layers className="h-4 w-4 text-indigo-400 shrink-0" />
              <div>
                <span className="text-slate-400 block">Storage Strategy</span>
                <span className="font-medium text-slate-200">
                  {currentMedia.is_chunked === 1
                    ? `19 MB Chunked (${currentMedia.total_chunks} parts on Telegram)`
                    : 'Direct Telegram Document'}
                </span>
              </div>
            </div>

            <div>
              <span className="text-slate-400 block mb-1">MIME Type</span>
              <span className="font-mono bg-vault-900 border border-vault-800 px-2 py-1 rounded text-slate-300">
                {currentMedia.mime_type}
              </span>
            </div>
          </div>
        </div>
      )}

      {/* Delete Confirmation Modal */}
      {showDeleteConfirm && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 backdrop-blur-sm p-4">
          <div className="w-full max-w-sm rounded-2xl bg-vault-900 border border-vault-800 p-6 shadow-2xl text-center">
            <div className="mx-auto mb-4 flex h-12 w-12 items-center justify-center rounded-full bg-red-500/20 text-red-400">
              <Trash2 className="h-6 w-6" />
            </div>
            <h3 className="text-lg font-bold text-white">Delete Media Permanently?</h3>
            <p className="mt-2 text-xs text-slate-400">
              This will remove the file from your CloudVault D1 database and delete all corresponding message documents from the private Telegram channel.
            </p>
            <div className="mt-6 flex items-center gap-3">
              <button
                onClick={() => setShowDeleteConfirm(false)}
                disabled={deleting}
                className="flex-1 rounded-xl bg-vault-800 hover:bg-vault-700 py-2.5 text-xs font-semibold text-slate-300 transition-colors"
              >
                Cancel
              </button>
              <button
                onClick={handleDelete}
                disabled={deleting}
                className="flex-1 rounded-xl bg-red-600 hover:bg-red-500 py-2.5 text-xs font-semibold text-white transition-colors"
              >
                {deleting ? 'Deleting...' : 'Delete'}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
