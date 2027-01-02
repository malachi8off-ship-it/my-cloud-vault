import React, { useState, useEffect } from 'react';
import { X, Share2, Copy, Check, Clock, Trash2, ExternalLink, Folder, Layers } from 'lucide-react';
import { MediaItem, DriveFolder, ShareLink } from '../types';
import { ApiClient, API_BASE_URL } from '../services/api';

interface ShareModalProps {
  media?: MediaItem | null;
  folder?: DriveFolder | null;
  mediaIds?: string[] | null;
  collectionTitle?: string;
  onClose: () => void;
}

export const ShareModal: React.FC<ShareModalProps> = ({ media, folder, mediaIds, collectionTitle, onClose }) => {
  const [duration, setDuration] = useState<'1h' | '24h' | '7d' | '30d' | 'never'>('24h');
  const [loading, setLoading] = useState(false);
  const [generatedLink, setGeneratedLink] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);
  const [activeShares, setActiveShares] = useState<ShareLink[]>([]);

  const isCollection = Array.isArray(mediaIds) && mediaIds.length > 0;
  const targetId = isCollection ? 'collection' : (folder ? folder.id : media?.id);
  const targetName = isCollection
    ? (collectionTitle || `${mediaIds!.length} Selected Items`)
    : (folder ? folder.name : (media?.file_name || 'Item'));
  const isFolder = !!folder && !isCollection;

  const loadActiveShares = async () => {
    if (!targetId || isCollection) return;
    try {
      const query = isFolder ? `folder_id=${encodeURIComponent(targetId)}` : `media_id=${encodeURIComponent(targetId)}`;
      const res = await ApiClient.fetchWithAuth(`/api/shares?${query}`);
      if (res.ok) {
        const list = await res.json() as ShareLink[];
        setActiveShares(Array.isArray(list) ? list : []);
      }
    } catch {}
  };

  useEffect(() => {
    loadActiveShares();
  }, [targetId, isFolder, isCollection]);

  const handleCreate = async () => {
    if (!targetId) return;
    setLoading(true);
    try {
      const payload = isCollection
        ? { media_ids: mediaIds, title: targetName, duration }
        : { ...(isFolder ? { folder_id: targetId } : { media_id: targetId }), duration };
      const res = await ApiClient.fetchWithAuth('/api/shares', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload)
      });

      if (res.ok) {
        const data = await res.json() as any;
        const shareOrigin = API_BASE_URL || window.location.origin;
        const fullUrl = `${shareOrigin}/s/${data.token}`;
        setGeneratedLink(fullUrl);
        if (!isCollection) {
          await loadActiveShares();
        }
      }
    } finally {
      setLoading(false);
    }
  };

  const handleCopy = (url: string) => {
    navigator.clipboard.writeText(url);
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
  };

  const handleRevoke = async (token: string) => {
    try {
      await ApiClient.fetchWithAuth(`/api/shares/${token}`, { method: 'DELETE' });
      setActiveShares(prev => prev.filter(s => s.token !== token));
      if (generatedLink && generatedLink.includes(token)) {
        setGeneratedLink(null);
      }
    } catch {}
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 backdrop-blur-sm p-4">
      <div className="w-full max-w-md rounded-2xl bg-vault-900 border border-vault-800 p-6 shadow-2xl">
        <div className="flex items-center justify-between pb-3 border-b border-vault-850">
          <div className="flex items-center gap-2">
            {isCollection ? (
              <Layers className="h-5 w-5 text-blue-500" />
            ) : isFolder ? (
              <Folder className="h-5 w-5 text-blue-500" />
            ) : (
              <Share2 className="h-5 w-5 text-blue-500" />
            )}
            <h3 className="font-semibold text-white text-base">
              {isCollection ? `Share ${mediaIds!.length} Items` : isFolder ? 'Share Folder' : 'Share File'}
            </h3>
          </div>
          <button onClick={onClose} className="text-slate-400 hover:text-white">
            <X className="h-5 w-5" />
          </button>
        </div>

        <div className="mt-4">
          <p className="text-xs text-slate-300 truncate font-medium">{targetName}</p>
          <p className="text-[11px] text-slate-500 mt-0.5">
            {isCollection
              ? `Create one public link containing all ${mediaIds!.length} selected files. Anyone with this link can view and download them without logging in.`
              : isFolder
              ? 'Create a public folder link. Recipients can browse subfolders, preview files, and download.'
              : 'Create an unlisted public link. Anyone with this link can view or download the file until it expires.'}
          </p>
        </div>

        {/* Expiry Selector */}
        <div className="mt-4">
          <label className="block text-xs font-medium text-slate-400 mb-2">Link Expiration</label>
          <div className="grid grid-cols-5 gap-1.5 text-xs">
            {[
              { id: '1h', label: '1 Hour' },
              { id: '24h', label: '24 Hours' },
              { id: '7d', label: '7 Days' },
              { id: '30d', label: '30 Days' },
              { id: 'never', label: 'Never' }
            ].map(item => (
              <button
                key={item.id}
                type="button"
                onClick={() => setDuration(item.id as any)}
                className={`py-2 px-1 rounded-xl text-center font-medium transition-colors ${
                  duration === item.id
                    ? 'bg-blue-600 text-white shadow-md shadow-blue-600/30'
                    : 'bg-vault-850 text-slate-400 hover:text-slate-200 border border-vault-800'
                }`}
              >
                {item.label}
              </button>
            ))}
          </div>
        </div>

        {/* Create Link Button */}
        <button
          onClick={handleCreate}
          disabled={loading}
          className="mt-5 w-full flex items-center justify-center gap-2 rounded-xl bg-blue-600 hover:bg-blue-500 py-2.5 text-sm font-semibold text-white shadow-lg shadow-blue-600/25 transition-all disabled:opacity-50"
        >
          {loading ? 'Creating Link...' : 'Generate Share Link'}
        </button>

        {/* Generated Link Display */}
        {generatedLink && (
          <div className="mt-4 rounded-xl bg-vault-950 border border-vault-800 p-3 space-y-2">
            <div className="flex items-center justify-between">
              <span className="text-[11px] font-semibold text-emerald-400 flex items-center gap-1">
                <Check className="h-3.5 w-3.5" /> Link Ready
              </span>
              <button
                onClick={() => handleCopy(generatedLink)}
                className="flex items-center gap-1 text-xs text-blue-400 hover:text-blue-300"
              >
                {copied ? <Check className="h-3.5 w-3.5" /> : <Copy className="h-3.5 w-3.5" />}
                <span>{copied ? 'Copied' : 'Copy'}</span>
              </button>
            </div>
            <p className="font-mono text-xs text-slate-300 break-all select-all bg-vault-900 p-2 rounded border border-vault-850">
              {generatedLink}
            </p>
          </div>
        )}

        {/* Active links list */}
        {activeShares.length > 0 && (
          <div className="mt-5 pt-4 border-t border-vault-850 space-y-2">
            <h4 className="text-xs font-semibold text-slate-400">Active Share Links for this item</h4>
            <div className="max-h-36 overflow-y-auto space-y-2">
              {activeShares.map(s => {
                const url = `${window.location.origin}/s/${s.token}`;
                const isExpired = s.expires_at !== null && Date.now() > s.expires_at;

                return (
                  <div
                    key={s.token}
                    className="flex items-center justify-between rounded-lg bg-vault-850/60 border border-vault-800 p-2 text-xs"
                  >
                    <div className="min-w-0 pr-2">
                      <div className="flex items-center gap-1.5 text-slate-300">
                        <Clock className="h-3 w-3 text-slate-400 shrink-0" />
                        <span className="truncate">
                          {s.expires_at ? `Expires ${new Date(s.expires_at).toLocaleDateString()}` : 'Never expires'}
                        </span>
                        {isExpired && <span className="text-[10px] text-red-400 font-semibold">(Expired)</span>}
                      </div>
                      <span className="text-[10px] text-slate-500">{s.views_count} views</span>
                    </div>

                    <div className="flex items-center gap-1 shrink-0">
                      <button
                        onClick={() => handleCopy(url)}
                        className="p-1 rounded bg-vault-900 hover:bg-vault-800 text-slate-300"
                        title="Copy URL"
                      >
                        <Copy className="h-3.5 w-3.5" />
                      </button>
                      <button
                        onClick={() => handleRevoke(s.token)}
                        className="p-1 rounded bg-vault-900 hover:bg-red-500/20 text-slate-400 hover:text-red-400"
                        title="Revoke link"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        )}
      </div>
    </div>
  );
};
