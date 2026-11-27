import React, { useState } from 'react';
import { FolderHeart, Plus, Images, X, Sparkles, Loader2 } from 'lucide-react';
import { Album } from '../types';

interface AlbumGridProps {
  albums: Album[];
  loading: boolean;
  onSelectAlbum: (album: Album) => void;
  onCreateAlbum: (name: string) => Promise<void>;
  onOrganizeFolders?: () => Promise<{ organizedCount: number; albumsCreated: number } | void>;
}

export const AlbumGrid: React.FC<AlbumGridProps> = ({
  albums,
  loading,
  onSelectAlbum,
  onCreateAlbum,
  onOrganizeFolders
}) => {
  const [showCreateModal, setShowCreateModal] = useState(false);
  const [albumName, setAlbumName] = useState('');
  const [creating, setCreating] = useState(false);
  const [organizing, setOrganizing] = useState(false);
  const [organizeMessage, setOrganizeMessage] = useState<string | null>(null);

  const handleOrganize = async () => {
    if (!onOrganizeFolders || organizing) return;
    setOrganizing(true);
    setOrganizeMessage(null);
    try {
      const res = await onOrganizeFolders();
      if (res) {
        setOrganizeMessage(
          res.organizedCount > 0
            ? `Organized ${res.organizedCount} items into ${res.albumsCreated > 0 ? `${res.albumsCreated} new ` : ''}folder albums.`
            : 'All items are already organized into albums.'
        );
        setTimeout(() => setOrganizeMessage(null), 5000);
      }
    } catch (err: any) {
      setOrganizeMessage(err?.message || 'Failed to auto-organize folders.');
    } finally {
      setOrganizing(false);
    }
  };

  const handleCreate = async () => {
    if (!albumName.trim()) return;
    setCreating(true);
    try {
      await onCreateAlbum(albumName.trim());
      setAlbumName('');
      setShowCreateModal(false);
    } finally {
      setCreating(false);
    }
  };

  return (
    <div className="max-w-6xl mx-auto px-4 py-6 pb-24">
      <div className="flex flex-wrap items-center justify-between gap-3 mb-6">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-white">Albums</h1>
          <p className="text-sm text-slate-400">Organize your camera roll into custom collections</p>
        </div>

        <div className="flex items-center gap-2">
          {onOrganizeFolders && (
            <button
              onClick={handleOrganize}
              disabled={organizing}
              className="flex items-center gap-2 rounded-xl bg-vault-900 hover:bg-vault-800 border border-vault-700 active:scale-95 px-3.5 py-2 text-xs sm:text-sm font-semibold text-slate-200 transition-all disabled:opacity-60"
            >
              {organizing ? (
                <Loader2 className="h-4 w-4 animate-spin text-blue-400" />
              ) : (
                <Sparkles className="h-4 w-4 text-blue-400" />
              )}
              <span>{organizing ? 'Organizing...' : 'Auto-Organize Folders'}</span>
            </button>
          )}

          <button
            onClick={() => setShowCreateModal(true)}
            className="flex items-center gap-2 rounded-xl bg-blue-600 hover:bg-blue-500 active:scale-95 px-4 py-2 text-xs sm:text-sm font-semibold text-white shadow-lg shadow-blue-600/20 transition-all"
          >
            <Plus className="h-4 w-4" />
            <span>New Album</span>
          </button>
        </div>
      </div>

      {organizeMessage && (
        <div className="mb-5 rounded-xl bg-blue-600/15 border border-blue-500/30 px-4 py-2.5 text-xs sm:text-sm text-blue-200 flex items-center justify-between">
          <span>{organizeMessage}</span>
          <button onClick={() => setOrganizeMessage(null)} className="text-blue-400 hover:text-white ml-3">
            <X className="h-4 w-4" />
          </button>
        </div>
      )}

      {loading && albums.length === 0 ? (
        <div className="py-20 text-center text-slate-400">
          <div className="mx-auto mb-3 h-8 w-8 animate-spin rounded-full border-2 border-blue-500 border-t-transparent" />
          <p>Loading albums...</p>
        </div>
      ) : albums.length === 0 ? (
        <div className="py-20 text-center rounded-2xl bg-vault-900/40 border border-vault-850 p-8">
          <div className="mx-auto mb-3 flex h-16 w-16 items-center justify-center rounded-2xl bg-vault-850 text-slate-500">
            <FolderHeart className="h-8 w-8" />
          </div>
          <h3 className="text-lg font-semibold text-white">No Albums Yet</h3>
          <p className="mt-1 text-sm text-slate-400 max-w-sm mx-auto">
            Create albums like "Vacations", "Family", or "Work" to group your photos and videos.
          </p>
          <button
            onClick={() => setShowCreateModal(true)}
            className="mt-4 rounded-xl bg-blue-600 hover:bg-blue-500 px-4 py-2 text-sm font-semibold text-white transition-colors"
          >
            Create First Album
          </button>
        </div>
      ) : (
        <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 gap-4">
          {albums.map(album => (
            <div
              key={album.id}
              onClick={() => onSelectAlbum(album)}
              className="group cursor-pointer rounded-2xl bg-vault-900 border border-vault-800 p-3 hover:border-vault-700 hover:shadow-xl transition-all"
            >
              <div className="relative aspect-square w-full rounded-xl bg-vault-850 overflow-hidden mb-3">
                {album.cover_thumbnail ? (
                  <img
                    src={album.cover_thumbnail}
                    alt={album.name}
                    className="h-full w-full object-cover transition-transform duration-300 group-hover:scale-105"
                  />
                ) : (
                  <div className="flex h-full w-full items-center justify-center text-slate-500">
                    <Images className="h-10 w-10 stroke-1" />
                  </div>
                )}
                <div className="absolute inset-0 bg-gradient-to-t from-black/60 via-transparent to-transparent opacity-40 group-hover:opacity-70 transition-opacity" />
              </div>

              <h4 className="font-semibold text-sm text-slate-100 truncate group-hover:text-blue-400 transition-colors">
                {album.name}
              </h4>
              <p className="text-xs text-slate-400 mt-0.5">
                {album.media_count || 0} {album.media_count === 1 ? 'item' : 'items'}
              </p>
            </div>
          ))}
        </div>
      )}

      {/* Create Album Modal */}
      {showCreateModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 backdrop-blur-sm p-4">
          <div className="w-full max-w-sm rounded-2xl bg-vault-900 border border-vault-800 p-6 shadow-2xl">
            <div className="flex items-center justify-between pb-3 border-b border-vault-850">
              <h3 className="font-bold text-white text-base">New Album</h3>
              <button onClick={() => setShowCreateModal(false)} className="text-slate-400 hover:text-white">
                <X className="h-5 w-5" />
              </button>
            </div>

            <div className="mt-4">
              <label className="block text-xs font-medium text-slate-400 mb-1.5">Album Name</label>
              <input
                type="text"
                value={albumName}
                onChange={(e) => setAlbumName(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') handleCreate();
                }}
                placeholder="e.g. Summer Vacation 2026"
                className="w-full rounded-xl bg-vault-950 border border-vault-700 px-3 py-2 text-sm text-white focus:outline-none focus:border-blue-500"
                autoFocus
              />
            </div>

            <div className="mt-6 flex items-center gap-2">
              <button
                onClick={() => setShowCreateModal(false)}
                className="flex-1 rounded-xl bg-vault-800 hover:bg-vault-700 py-2.5 text-xs font-semibold text-slate-300 transition-colors"
              >
                Cancel
              </button>
              <button
                onClick={handleCreate}
                disabled={creating || !albumName.trim()}
                className="flex-1 rounded-xl bg-blue-600 hover:bg-blue-500 py-2.5 text-xs font-semibold text-white transition-colors disabled:opacity-50"
              >
                {creating ? 'Creating...' : 'Create'}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
