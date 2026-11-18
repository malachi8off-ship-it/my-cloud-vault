import React, { useState, useEffect } from 'react';
import { ArrowLeft, Trash2, UploadCloud, Images } from 'lucide-react';
import { Album, MediaItem } from '../types';
import { ApiClient } from '../services/api';
import { MediaCard } from './MediaCard';

interface AlbumDetailProps {
  album: Album;
  onBack: () => void;
  onSelectMedia: (item: MediaItem) => void;
  onDeleteAlbum: (id: string) => Promise<void>;
  onUploadToAlbum: (albumId: string) => void;
}

export const AlbumDetail: React.FC<AlbumDetailProps> = ({
  album,
  onBack,
  onSelectMedia,
  onDeleteAlbum,
  onUploadToAlbum
}) => {
  const [mediaList, setMediaList] = useState<MediaItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [deleting, setDeleting] = useState(false);

  const loadMedia = async () => {
    setLoading(true);
    try {
      const res = await ApiClient.fetchWithAuth(`/api/albums/${album.id}`);
      if (res.ok) {
        const data = await res.json() as any;
        setMediaList(data.media || []);
      }
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadMedia();
  }, [album.id]);

  const handleDelete = async () => {
    if (!confirm(`Are you sure you want to delete the album "${album.name}"? Media files will not be deleted.`)) {
      return;
    }
    setDeleting(true);
    try {
      await onDeleteAlbum(album.id);
      onBack();
    } finally {
      setDeleting(false);
    }
  };

  return (
    <div className="max-w-6xl mx-auto px-4 py-6 pb-24">
      {/* Top Header */}
      <div className="flex items-center justify-between mb-6">
        <div className="flex items-center gap-3">
          <button
            onClick={onBack}
            className="flex h-10 w-10 items-center justify-center rounded-xl bg-vault-900 border border-vault-800 text-slate-400 hover:text-white transition-colors"
          >
            <ArrowLeft className="h-5 w-5" />
          </button>
          <div>
            <h1 className="text-2xl font-bold tracking-tight text-white">{album.name}</h1>
            <p className="text-xs text-slate-400">
              {mediaList.length} {mediaList.length === 1 ? 'item' : 'items'}
            </p>
          </div>
        </div>

        <div className="flex items-center gap-2">
          <button
            onClick={() => onUploadToAlbum(album.id)}
            className="flex items-center gap-2 rounded-xl bg-blue-600 hover:bg-blue-500 px-3.5 py-2 text-xs font-semibold text-white shadow-lg shadow-blue-600/20 transition-all"
          >
            <UploadCloud className="h-4 w-4" />
            <span className="hidden sm:inline">Add Photos</span>
          </button>
          <button
            onClick={handleDelete}
            disabled={deleting}
            className="flex h-9 w-9 items-center justify-center rounded-xl bg-vault-900 border border-vault-800 text-slate-400 hover:text-red-400 hover:border-red-500/30 transition-colors"
            title="Delete Album"
          >
            <Trash2 className="h-4 w-4" />
          </button>
        </div>
      </div>

      {/* Album Content */}
      {loading ? (
        <div className="py-20 text-center text-slate-400">
          <div className="mx-auto mb-3 h-8 w-8 animate-spin rounded-full border-2 border-blue-500 border-t-transparent" />
          <p>Loading album photos...</p>
        </div>
      ) : mediaList.length === 0 ? (
        <div className="py-20 text-center rounded-2xl bg-vault-900/40 border border-vault-850 p-8">
          <div className="mx-auto mb-3 flex h-14 w-14 items-center justify-center rounded-2xl bg-vault-850 text-slate-500">
            <Images className="h-7 w-7" />
          </div>
          <h3 className="text-base font-semibold text-white">This Album is Empty</h3>
          <p className="mt-1 text-xs text-slate-400 max-w-sm mx-auto">
            Upload new media to this album or move existing media into it from the lightbox.
          </p>
          <button
            onClick={() => onUploadToAlbum(album.id)}
            className="mt-4 rounded-xl bg-blue-600 hover:bg-blue-500 px-4 py-2 text-xs font-semibold text-white"
          >
            Upload Now
          </button>
        </div>
      ) : (
        <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5 gap-3">
          {mediaList.map(item => (
            <MediaCard
              key={item.id}
              media={item}
              onClick={() => onSelectMedia(item)}
            />
          ))}
        </div>
      )}
    </div>
  );
};
