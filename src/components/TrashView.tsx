import React, { useState, useEffect, useCallback } from 'react';
import {
  Trash2,
  RotateCcw,
  Folder,
  FileText,
  Film,
  Image as ImageIcon,
  AlertTriangle,
  CheckSquare,
  Square,
  Loader2,
  Clock,
  ArrowLeft
} from 'lucide-react';
import { DriveFolder, MediaItem } from '../types';
import { ApiClient } from '../services/api';

interface TrashedFolder extends DriveFolder {
  days_remaining: number;
}

interface TrashedFile extends MediaItem {
  days_remaining: number;
}

interface TrashViewProps {
  onBack?: () => void;
  onRestored?: () => void;
}

function formatBytes(bytes: number, decimals = 2): string {
  if (!bytes || bytes === 0) return '0 B';
  const k = 1024;
  const dm = decimals < 0 ? 0 : decimals;
  const sizes = ['B', 'KB', 'MB', 'GB', 'TB'];
  const i = Math.floor(Math.log(bytes) / Math.log(k));
  return `${parseFloat((bytes / Math.pow(k, i)).toFixed(dm))} ${sizes[i]}`;
}

export const TrashView: React.FC<TrashViewProps> = ({ onBack, onRestored }) => {
  const [folders, setFolders] = useState<TrashedFolder[]>([]);
  const [files, setFiles] = useState<TrashedFile[]>([]);
  const [loading, setLoading] = useState(true);
  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set());
  const [busyAction, setBusyAction] = useState<string | null>(null);
  const [showEmptyConfirm, setShowEmptyConfirm] = useState(false);

  const loadTrash = useCallback(async () => {
    setLoading(true);
    try {
      const res = await ApiClient.fetchWithAuth('/api/trash');
      if (res.ok) {
        const data = await res.json() as any;
        setFolders(Array.isArray(data.folders) ? data.folders : []);
        setFiles(Array.isArray(data.files) ? data.files : []);
      }
    } catch (e) {
      console.error('Failed to load Trash:', e);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadTrash();
  }, [loadTrash]);

  const toggleSelect = (id: string) => {
    setSelectedIds(prev => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const handleRestore = async (ids: string[], type: 'media' | 'folder' | 'mixed') => {
    if (ids.length === 0) return;
    setBusyAction('Restoring items...');
    try {
      const res = await ApiClient.fetchWithAuth('/api/trash/restore', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ ids, type })
      });
      if (res.ok) {
        setSelectedIds(new Set());
        await loadTrash();
        window.dispatchEvent(new CustomEvent('vault-media-uploaded'));
        window.dispatchEvent(new CustomEvent('vault-drive-uploaded'));
        window.dispatchEvent(new CustomEvent('vault-trash-changed'));
        if (onRestored) onRestored();
      }
    } finally {
      setBusyAction(null);
    }
  };

  const handlePermanentDelete = async (ids: string[]) => {
    if (ids.length === 0) return;
    if (!confirm(`Permanently delete ${ids.length} item(s)? This cannot be undone.`)) return;

    setBusyAction('Permanently deleting...');
    try {
      const res = await ApiClient.fetchWithAuth('/api/trash', {
        method: 'DELETE',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ ids })
      });
      if (res.ok) {
        setSelectedIds(new Set());
        await loadTrash();
        window.dispatchEvent(new CustomEvent('vault-media-deleted'));
        window.dispatchEvent(new CustomEvent('vault-trash-changed'));
      }
    } finally {
      setBusyAction(null);
    }
  };

  const handleEmptyTrash = async () => {
    setBusyAction('Emptying Trash...');
    try {
      const res = await ApiClient.fetchWithAuth('/api/trash', {
        method: 'DELETE',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ emptyAll: true })
      });
      if (res.ok) {
        setShowEmptyConfirm(false);
        setSelectedIds(new Set());
        await loadTrash();
        window.dispatchEvent(new CustomEvent('vault-media-deleted'));
        window.dispatchEvent(new CustomEvent('vault-trash-changed'));
      }
    } finally {
      setBusyAction(null);
    }
  };

  const totalCount = folders.length + files.length;

  return (
    <div className="max-w-6xl mx-auto px-4 py-6 pb-28 space-y-5">
      {/* Header & 30-Day Retention Banner */}
      <div className="rounded-2xl bg-vault-900 border border-vault-800 p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-3">
            {onBack && (
              <button
                onClick={onBack}
                className="flex h-9 w-9 items-center justify-center rounded-xl bg-vault-800 hover:bg-vault-750 text-slate-300 hover:text-white transition-colors"
                title="Back"
              >
                <ArrowLeft className="h-4 w-4" />
              </button>
            )}
            <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-red-500/15 text-red-400">
              <Trash2 className="h-5 w-5" />
            </div>
            <div>
              <h1 className="text-lg font-bold text-white">Trash Bin</h1>
              <p className="text-xs text-slate-400">
                {totalCount} {totalCount === 1 ? 'item' : 'items'} in Trash
              </p>
            </div>
          </div>

          {totalCount > 0 && (
            <button
              onClick={() => setShowEmptyConfirm(true)}
              disabled={!!busyAction}
              className="flex items-center gap-1.5 rounded-xl bg-red-600/20 hover:bg-red-600/30 border border-red-500/30 px-4 py-2 text-xs font-semibold text-red-400 transition-colors disabled:opacity-50"
            >
              <Trash2 className="h-3.5 w-3.5" />
              <span>Empty Trash</span>
            </button>
          )}
        </div>

        <div className="rounded-xl bg-amber-500/10 border border-amber-500/20 px-4 py-2.5 flex items-center gap-2.5 text-xs text-amber-200">
          <AlertTriangle className="h-4 w-4 text-amber-400 shrink-0" />
          <span>Items in Trash are automatically and permanently deleted after 30 days.</span>
        </div>

        {/* Multi-Select Bulk Action Bar */}
        {selectedIds.size > 0 && (
          <div className="rounded-xl bg-vault-950 border border-vault-800 px-4 py-2.5 flex flex-wrap items-center justify-between gap-3 text-xs">
            <span className="font-semibold text-white">{selectedIds.size} selected</span>
            <div className="flex items-center gap-2">
              <button
                onClick={() => handleRestore(Array.from(selectedIds), 'mixed')}
                disabled={!!busyAction}
                className="flex items-center gap-1.5 rounded-lg bg-blue-600 hover:bg-blue-500 px-3 py-1.5 font-semibold text-white"
              >
                <RotateCcw className="h-3.5 w-3.5" />
                <span>Restore Selected</span>
              </button>
              <button
                onClick={() => handlePermanentDelete(Array.from(selectedIds))}
                disabled={!!busyAction}
                className="flex items-center gap-1.5 rounded-lg bg-red-600 hover:bg-red-500 px-3 py-1.5 font-semibold text-white"
              >
                <Trash2 className="h-3.5 w-3.5" />
                <span>Delete Forever</span>
              </button>
            </div>
          </div>
        )}
      </div>

      {busyAction && (
        <div className="rounded-xl bg-blue-600/15 border border-blue-500/30 px-4 py-3 flex items-center gap-2 text-xs text-blue-200">
          <Loader2 className="h-4 w-4 animate-spin text-blue-400" />
          <span>{busyAction}</span>
        </div>
      )}

      {/* Trash Items List */}
      {loading ? (
        <div className="py-20 text-center text-slate-400">
          <Loader2 className="h-8 w-8 animate-spin text-blue-500 mx-auto mb-3" />
          <p className="text-xs">Loading Trash...</p>
        </div>
      ) : totalCount === 0 ? (
        <div className="rounded-2xl bg-vault-900/50 border border-dashed border-vault-800 py-16 text-center space-y-2">
          <Trash2 className="h-12 w-12 text-slate-600 mx-auto" />
          <h3 className="text-base font-semibold text-white">Trash is empty</h3>
          <p className="text-xs text-slate-400">Deleted photos, videos, folders, and files will appear here for 30 days.</p>
        </div>
      ) : (
        <div className="rounded-2xl bg-vault-900 border border-vault-800 divide-y divide-vault-850 overflow-hidden">
          {folders.map((folder) => {
            const isSelected = selectedIds.has(folder.id);
            return (
              <div
                key={folder.id}
                className="flex flex-wrap sm:flex-nowrap items-center justify-between px-4 py-3 hover:bg-vault-850/50 transition-colors gap-3"
              >
                <div className="flex items-center gap-3 min-w-0 flex-1">
                  <button
                    onClick={() => toggleSelect(folder.id)}
                    className="text-slate-400 hover:text-white shrink-0"
                  >
                    {isSelected ? <CheckSquare className="h-4 w-4 text-blue-500" /> : <Square className="h-4 w-4" />}
                  </button>
                  <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-amber-500/15 text-amber-400 shrink-0">
                    <Folder className="h-5 w-5" />
                  </div>
                  <div className="min-w-0">
                    <div className="flex items-center gap-2">
                      <p className="text-sm font-medium text-white truncate">{folder.name}</p>
                      <span className="flex items-center gap-1 rounded-full bg-amber-500/10 border border-amber-500/20 px-2 py-0.5 text-[10px] font-medium text-amber-300 shrink-0">
                        <Clock className="h-2.5 w-2.5" />
                        {folder.days_remaining} days left
                      </span>
                    </div>
                    <p className="text-[11px] text-slate-500">
                      Folder • Deleted {folder.deleted_at ? new Date(folder.deleted_at.replace(' ', 'T') + 'Z').toLocaleDateString() : ''}
                    </p>
                  </div>
                </div>

                <div className="flex items-center gap-2 shrink-0 ml-auto">
                  <button
                    onClick={() => handleRestore([folder.id], 'folder')}
                    disabled={!!busyAction}
                    className="flex items-center gap-1 rounded-lg bg-vault-800 hover:bg-blue-600 px-3 py-1.5 text-xs font-medium text-slate-200 hover:text-white transition-colors"
                  >
                    <RotateCcw className="h-3.5 w-3.5" />
                    <span>Restore</span>
                  </button>
                  <button
                    onClick={() => handlePermanentDelete([folder.id])}
                    disabled={!!busyAction}
                    className="flex items-center gap-1 rounded-lg bg-vault-800 hover:bg-red-600/30 px-3 py-1.5 text-xs font-medium text-red-400 transition-colors"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                    <span className="hidden sm:inline">Delete Forever</span>
                  </button>
                </div>
              </div>
            );
          })}

          {files.map((file) => {
            const isSelected = selectedIds.has(file.id);
            const mime = (file.mime_type || '').toLowerCase();
            return (
              <div
                key={file.id}
                className="flex flex-wrap sm:flex-nowrap items-center justify-between px-4 py-3 hover:bg-vault-850/50 transition-colors gap-3"
              >
                <div className="flex items-center gap-3 min-w-0 flex-1">
                  <button
                    onClick={() => toggleSelect(file.id)}
                    className="text-slate-400 hover:text-white shrink-0"
                  >
                    {isSelected ? <CheckSquare className="h-4 w-4 text-blue-500" /> : <Square className="h-4 w-4" />}
                  </button>

                  {file.has_thumbnail ? (
                    <img
                      src={ApiClient.getAuthenticatedUrl(`/api/media/${file.id}/thumb`)}
                      alt={file.file_name}
                      className="h-9 w-9 rounded-lg object-cover bg-vault-950 shrink-0"
                    />
                  ) : (
                    <div className="flex h-9 w-9 items-center justify-center rounded-lg bg-vault-950 border border-vault-800 shrink-0">
                      {mime.startsWith('video/') ? (
                        <Film className="h-4 w-4 text-purple-400" />
                      ) : mime.startsWith('image/') ? (
                        <ImageIcon className="h-4 w-4 text-cyan-400" />
                      ) : (
                        <FileText className="h-4 w-4 text-blue-400" />
                      )}
                    </div>
                  )}

                  <div className="min-w-0">
                    <div className="flex items-center gap-2">
                      <p className="text-sm font-medium text-slate-100 truncate">{file.file_name}</p>
                      <span className="flex items-center gap-1 rounded-full bg-amber-500/10 border border-amber-500/20 px-2 py-0.5 text-[10px] font-medium text-amber-300 shrink-0">
                        <Clock className="h-2.5 w-2.5" />
                        {file.days_remaining} days left
                      </span>
                    </div>
                    <p className="text-[11px] text-slate-500">
                      {formatBytes(file.file_size)} • Deleted {file.deleted_at ? new Date(file.deleted_at.replace(' ', 'T') + 'Z').toLocaleDateString() : ''}
                    </p>
                  </div>
                </div>

                <div className="flex items-center gap-2 shrink-0 ml-auto">
                  <button
                    onClick={() => handleRestore([file.id], 'media')}
                    disabled={!!busyAction}
                    className="flex items-center gap-1 rounded-lg bg-vault-800 hover:bg-blue-600 px-3 py-1.5 text-xs font-medium text-slate-200 hover:text-white transition-colors"
                  >
                    <RotateCcw className="h-3.5 w-3.5" />
                    <span>Restore</span>
                  </button>
                  <button
                    onClick={() => handlePermanentDelete([file.id])}
                    disabled={!!busyAction}
                    className="flex items-center gap-1 rounded-lg bg-vault-800 hover:bg-red-600/30 px-3 py-1.5 text-xs font-medium text-red-400 transition-colors"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                    <span className="hidden sm:inline">Delete Forever</span>
                  </button>
                </div>
              </div>
            );
          })}
        </div>
      )}

      {/* Empty Trash Confirmation Modal */}
      {showEmptyConfirm && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 backdrop-blur-sm p-4">
          <div className="w-full max-w-sm rounded-2xl bg-vault-900 border border-vault-800 p-6 shadow-2xl text-center space-y-4">
            <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-full bg-red-500/20 text-red-400">
              <Trash2 className="h-6 w-6" />
            </div>
            <div>
              <h3 className="text-lg font-bold text-white">Empty Trash Permanently?</h3>
              <p className="mt-1.5 text-xs text-slate-400">
                All {totalCount} items in Trash will be permanently deleted from CloudVault and Telegram. This action cannot be undone.
              </p>
            </div>
            <div className="flex items-center gap-3 pt-2">
              <button
                onClick={() => setShowEmptyConfirm(false)}
                className="flex-1 rounded-xl bg-vault-800 hover:bg-vault-700 py-2.5 text-xs font-semibold text-slate-300"
              >
                Cancel
              </button>
              <button
                onClick={handleEmptyTrash}
                className="flex-1 rounded-xl bg-red-600 hover:bg-red-500 py-2.5 text-xs font-semibold text-white"
              >
                Empty Trash
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
