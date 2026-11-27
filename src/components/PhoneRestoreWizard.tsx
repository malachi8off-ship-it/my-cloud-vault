import React, { useState, useMemo, useEffect } from 'react';
import {
  Smartphone,
  Download,
  Filter,
  Calendar,
  FolderHeart,
  User,
  CheckSquare,
  Square,
  Layers,
  ArrowRight,
  HardDrive,
  Info,
  Loader2
} from 'lucide-react';
import { MediaItem, Album, UserProfile } from '../types';
import { ApiClient } from '../services/api';

interface PhoneRestoreWizardProps {
  media: MediaItem[];
  albums: Album[];
  profiles: UserProfile[];
  onStartRestore: (selectedMedia: MediaItem[]) => void;
  onEnterManualSelect: () => void;
  selectedManualIds?: Set<string>;
}

function formatBytes(bytes: number, decimals = 2): string {
  if (bytes === 0) return '0 B';
  const k = 1024;
  const dm = decimals < 0 ? 0 : decimals;
  const sizes = ['B', 'KB', 'MB', 'GB', 'TB'];
  const i = Math.floor(Math.log(bytes) / Math.log(k));
  return parseFloat((bytes / Math.pow(k, i)).toFixed(dm)) + ' ' + sizes[i];
}

export const PhoneRestoreWizard: React.FC<PhoneRestoreWizardProps> = ({
  media,
  albums,
  profiles,
  onStartRestore,
  onEnterManualSelect,
  selectedManualIds = new Set()
}) => {
  const [uploaderFilter, setUploaderFilter] = useState<string>('all');
  const [selectedAlbumId, setSelectedAlbumId] = useState<string>('all');
  const [startDate, setStartDate] = useState<string>('');
  const [endDate, setEndDate] = useState<string>('');
  const [mediaTypeFilter, setMediaTypeFilter] = useState<'all' | 'image' | 'video'>('all');
  const [useManualSelection, setUseManualSelection] = useState<boolean>(false);

  const safeAlbums = Array.isArray(albums) ? albums : [];
  const safeProfiles = Array.isArray(profiles) ? profiles : [];
  const safeMedia = Array.isArray(media) ? media : [];

  // Database-wide matched count and size for Smart Filter Rules
  const [serverStats, setServerStats] = useState<{ total_count: number; total_bytes: number } | null>(null);
  const [loadingServerStats, setLoadingServerStats] = useState(false);
  const [fetchingFullBatch, setFetchingFullBatch] = useState(false);

  // Fetch true server-side D1 stats for smart filter rules
  useEffect(() => {
    if (useManualSelection) return;

    let cancelled = false;
    const fetchStats = async () => {
      setLoadingServerStats(true);
      try {
        const params = new URLSearchParams();
        if (uploaderFilter !== 'all') params.set('uploaded_by', uploaderFilter);
        if (selectedAlbumId !== 'all') params.set('album_id', selectedAlbumId);
        if (mediaTypeFilter !== 'all') params.set('media_type', mediaTypeFilter);
        if (startDate) {
          const sDate = new Date(startDate);
          if (!isNaN(sDate.getTime())) {
            params.set('startDate', sDate.toISOString());
          }
        }
        if (endDate) {
          const eDate = new Date(endDate);
          if (!isNaN(eDate.getTime())) {
            eDate.setHours(23, 59, 59, 999);
            params.set('endDate', eDate.toISOString());
          }
        }
        params.set('summary_only', 'true');

        const res = await ApiClient.fetchWithAuth(`/api/media?${params.toString()}`);
        if (res.ok && !cancelled) {
          const data = await res.json() as any;
          setServerStats({
            total_count: Number(data?.total_count) || 0,
            total_bytes: Number(data?.total_bytes) || 0
          });
        }
      } catch (e) {
        console.warn('Failed to query restore summary:', e);
      } finally {
        if (!cancelled) setLoadingServerStats(false);
      }
    };

    fetchStats();
    return () => { cancelled = true; };
  }, [uploaderFilter, selectedAlbumId, mediaTypeFilter, startDate, endDate, useManualSelection]);

  // Local matching for manual selection mode
  const localManualMatchedItems = useMemo(() => {
    if (useManualSelection && selectedManualIds && selectedManualIds.size > 0) {
      return safeMedia.filter(m => m && selectedManualIds.has(m.id));
    }
    return [];
  }, [safeMedia, useManualSelection, selectedManualIds]);

  const handleStartRestoreDownload = async () => {
    if (useManualSelection) {
      onStartRestore(localManualMatchedItems);
      return;
    }

    // Smart rules: query matching items across D1
    setFetchingFullBatch(true);
    try {
      const params = new URLSearchParams();
      if (uploaderFilter !== 'all') params.set('uploaded_by', uploaderFilter);
      if (selectedAlbumId !== 'all') params.set('album_id', selectedAlbumId);
      if (mediaTypeFilter !== 'all') params.set('media_type', mediaTypeFilter);
      if (startDate) {
        const sDate = new Date(startDate);
        if (!isNaN(sDate.getTime())) {
          params.set('startDate', sDate.toISOString());
        }
      }
      if (endDate) {
        const eDate = new Date(endDate);
        if (!isNaN(eDate.getTime())) {
          eDate.setHours(23, 59, 59, 999);
          params.set('endDate', eDate.toISOString());
        }
      }
      params.set('limit', '5000');

      const res = await ApiClient.fetchWithAuth(`/api/media?${params.toString()}`);
      if (res.ok) {
        const data = await res.json() as any;
        const allMatchingItems: MediaItem[] = Array.isArray(data?.items) ? data.items : [];
        onStartRestore(allMatchingItems);
      }
    } catch (e) {
      console.error('Failed to fetch full restore batch:', e);
    } finally {
      setFetchingFullBatch(false);
    }
  };

  const displayCount = useManualSelection
    ? (selectedManualIds?.size || 0)
    : (Number(serverStats?.total_count) || 0);

  const displayBytes = useManualSelection
    ? localManualMatchedItems.reduce((sum, item) => sum + (Number(item?.file_size) || 0), 0)
    : (Number(serverStats?.total_bytes) || 0);

  const availableUploaders = useMemo(() => {
    const set = new Set<string>();
    safeProfiles.forEach(p => { if (p?.name) set.add(p.name); });
    safeMedia.forEach(m => {
      if (m?.uploaded_by) set.add(m.uploaded_by);
    });
    return Array.from(set);
  }, [safeProfiles, safeMedia]);

  return (
    <div className="rounded-2xl bg-vault-900 border border-vault-800 p-5 space-y-5">
      {/* Header */}
      <div className="flex items-center gap-3">
        <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-gradient-to-tr from-cyan-600 to-blue-600 text-white shadow-lg shadow-cyan-600/20">
          <Smartphone className="h-5 w-5" />
        </div>
        <div>
          <h3 className="font-semibold text-white text-sm">
            Selective Phone-Switch Restore Wizard
          </h3>
          <p className="text-xs text-slate-400">
            Switching to a new device? Restore selected camera-roll photos and videos directly into your phone.
          </p>
        </div>
      </div>

      {/* Mode Toggle: Filters vs Manual Selection */}
      <div className="flex rounded-xl bg-vault-950 p-1 border border-vault-850 text-xs">
        <button
          type="button"
          onClick={() => setUseManualSelection(false)}
          className={`flex-1 py-1.5 px-3 rounded-lg font-medium transition-colors ${
            !useManualSelection
              ? 'bg-blue-600 text-white shadow-sm'
              : 'text-slate-400 hover:text-slate-200'
          }`}
        >
          Smart Filter Rules
        </button>
        <button
          type="button"
          onClick={() => {
            setUseManualSelection(true);
            onEnterManualSelect();
          }}
          className={`flex-1 py-1.5 px-3 rounded-lg font-medium transition-colors ${
            useManualSelection
              ? 'bg-blue-600 text-white shadow-sm'
              : 'text-slate-400 hover:text-slate-200'
          }`}
        >
          Manual Multi-Select {selectedManualIds.size > 0 && `(${selectedManualIds.size})`}
        </button>
      </div>

      {!useManualSelection ? (
        <div className="space-y-3.5">
          {/* Uploader Profile Selector */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-medium text-slate-300 mb-1.5">
                Uploader Profile
              </label>
              <select
                value={uploaderFilter}
                onChange={(e) => setUploaderFilter(e.target.value)}
                className="w-full rounded-xl bg-vault-950 border border-vault-800 px-3 py-2 text-xs text-slate-200 focus:outline-none focus:border-blue-500 cursor-pointer"
              >
                <option value="all">Entire Family Vault</option>
                {availableUploaders.map(name => (
                  <option key={name} value={name}>{name}'s Uploads Only</option>
                ))}
              </select>
            </div>

            {/* Album Selector */}
            <div>
              <label className="block text-xs font-medium text-slate-300 mb-1.5">
                Album Filter
              </label>
              <select
                value={selectedAlbumId}
                onChange={(e) => setSelectedAlbumId(e.target.value)}
                className="w-full rounded-xl bg-vault-950 border border-vault-800 px-3 py-2 text-xs text-slate-200 focus:outline-none focus:border-blue-500 cursor-pointer"
              >
                <option value="all">All Photos & Albums</option>
                <option value="none">Camera Roll (Unsorted only)</option>
                {safeAlbums.map(a => (
                  <option key={a.id} value={a.id}>{a.name}</option>
                ))}
              </select>
            </div>
          </div>

          {/* Media Type & Date Range */}
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <div>
              <label className="block text-xs font-medium text-slate-300 mb-1.5">
                Media Type
              </label>
              <select
                value={mediaTypeFilter}
                onChange={(e) => setMediaTypeFilter(e.target.value as any)}
                className="w-full rounded-xl bg-vault-950 border border-vault-800 px-3 py-2 text-xs text-slate-200 focus:outline-none focus:border-blue-500 cursor-pointer"
              >
                <option value="all">Photos & Videos</option>
                <option value="image">Photos Only</option>
                <option value="video">Videos Only</option>
              </select>
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-300 mb-1.5">
                Date Taken (From)
              </label>
              <input
                type="date"
                value={startDate}
                onChange={(e) => setStartDate(e.target.value)}
                className="w-full rounded-xl bg-vault-950 border border-vault-800 px-3 py-2 text-xs text-slate-200 focus:outline-none focus:border-blue-500"
              />
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-300 mb-1.5">
                Date Taken (To)
              </label>
              <input
                type="date"
                value={endDate}
                onChange={(e) => setEndDate(e.target.value)}
                className="w-full rounded-xl bg-vault-950 border border-vault-800 px-3 py-2 text-xs text-slate-200 focus:outline-none focus:border-blue-500"
              />
            </div>
          </div>
        </div>
      ) : (
        <div className="rounded-xl bg-vault-950 border border-vault-850 p-4 space-y-2 text-xs">
          <div className="flex items-center justify-between">
            <span className="font-semibold text-slate-200">
              {selectedManualIds.size} files manually selected from Gallery
            </span>
            <button
              onClick={onEnterManualSelect}
              className="text-blue-400 hover:text-blue-300 font-medium text-xs underline"
            >
              Choose More in Gallery
            </button>
          </div>
          <p className="text-slate-400 text-[11px]">
            You can tick photos directly from the All Photos grid using the checkboxes, then return here to download.
          </p>
        </div>
      )}

      {/* Summary Box & Action */}
      <div className="rounded-xl bg-vault-950 border border-vault-850 p-4 flex flex-col sm:flex-row items-center justify-between gap-4">
        <div className="space-y-1 text-center sm:text-left">
          <span className="text-[11px] text-slate-400 block font-medium">Matching Restore Batch:</span>
          <div className="flex items-center gap-2">
            {loadingServerStats ? (
              <div className="flex items-center gap-2 py-1">
                <Loader2 className="h-4 w-4 animate-spin text-blue-500" />
                <span className="text-xs text-slate-400">Scanning Cloud Vault...</span>
              </div>
            ) : (
              <>
                <span className="text-xl font-bold font-mono text-white">
                  {displayCount}
                </span>
                <span className="text-xs text-slate-400">files</span>
                <span className="text-slate-600">•</span>
                <span className="text-xl font-bold font-mono text-blue-400">
                  {formatBytes(displayBytes)}
                </span>
                <span className="text-xs text-slate-400">total</span>
              </>
            )}
          </div>
        </div>

        <button
          onClick={handleStartRestoreDownload}
          disabled={displayCount === 0 || fetchingFullBatch}
          className="w-full sm:w-auto flex items-center justify-center gap-2 rounded-xl bg-gradient-to-r from-blue-600 to-indigo-600 hover:from-blue-500 hover:to-indigo-500 active:scale-95 px-6 py-3 font-semibold text-white shadow-xl shadow-blue-600/25 transition-all disabled:opacity-40 disabled:cursor-not-allowed text-xs sm:text-sm"
        >
          {fetchingFullBatch ? (
            <>
              <Loader2 className="h-4 w-4 animate-spin" />
              <span>Preparing Download Queue...</span>
            </>
          ) : (
            <>
              <Download className="h-4 w-4" />
              <span>Start Restore Download ({formatBytes(displayBytes)})</span>
            </>
          )}
        </button>
      </div>

      <div className="flex items-start gap-2 text-[11px] text-slate-500">
        <Info className="h-3.5 w-3.5 shrink-0 mt-0.5 text-slate-400" />
        <span>
          Files download 2 at a time via zero-RAM disk streaming (desktop) or IndexedDB buffer (Android) to keep mobile memory safe.
        </span>
      </div>
    </div>
  );
};
