import React, { useState, useEffect, useCallback } from 'react';
import { HardDrive, Image as ImageIcon, Film, Layers, Infinity, RefreshCw, Users, User } from 'lucide-react';
import { StorageStats } from '../types';
import { ApiClient } from '../services/api';

interface StorageStatsBarProps {
  className?: string;
  variant?: 'compact' | 'detailed';
}

function formatBytes(bytes: number): { value: string; unit: string } {
  if (bytes <= 0) return { value: '0.00', unit: 'MB' };
  const k = 1024;
  const sizes = ['B', 'KB', 'MB', 'GB', 'TB', 'PB'];
  // For small numbers default to MB for clean display, otherwise appropriate unit
  const i = Math.floor(Math.log(bytes) / Math.log(k));
  const unitIndex = Math.max(2, i); // at least MB
  const formatted = (bytes / Math.pow(k, unitIndex)).toFixed(2);
  return { value: formatted, unit: sizes[unitIndex] || 'GB' };
}

export const StorageStatsBar: React.FC<StorageStatsBarProps> = ({
  className = '',
  variant = 'compact'
}) => {
  const [stats, setStats] = useState<StorageStats | null>(null);
  const [loading, setLoading] = useState(false);

  const fetchStats = useCallback(async () => {
    setLoading(true);
    try {
      const res = await ApiClient.fetchWithAuth('/api/stats');
      if (res.ok) {
        const data = await res.json() as StorageStats;
        setStats(data);
      } else {
        const errJson = await res.json().catch(() => ({}));
        console.error('Failed to fetch stats:', res.status, errJson);
      }
    } catch (err) {
      console.error('Error fetching storage stats:', err);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    fetchStats();

    let timer: ReturnType<typeof setTimeout> | null = null;
    const handleRefresh = () => {
      if (timer) clearTimeout(timer);
      timer = setTimeout(() => {
        fetchStats();
      }, 5000);
    };

    window.addEventListener('vault-media-uploaded', handleRefresh);
    window.addEventListener('vault-media-deleted', handleRefresh);

    return () => {
      window.removeEventListener('vault-media-uploaded', handleRefresh);
      window.removeEventListener('vault-media-deleted', handleRefresh);
      if (timer) clearTimeout(timer);
    };
  }, [fetchStats]);

  const totalBytesNum = Number(stats?.totalBytes) || 0;
  const photoBytesNum = Number(stats?.photoBytes) || 0;
  const videoBytesNum = Number(stats?.videoBytes) || 0;
  const totalFilesNum = Number(stats?.totalFiles) || 0;
  const photoCountNum = Number(stats?.photoCount) || 0;
  const videoCountNum = Number(stats?.videoCount) || 0;
  const totalChunksNum = Number(stats?.totalChunks) || 0;
  const safeByUploader = Array.isArray(stats?.byUploader) ? stats.byUploader : [];

  const { value: totalValue, unit: totalUnit } = formatBytes(totalBytesNum);
  const { value: photoValue, unit: photoUnit } = formatBytes(photoBytesNum);
  const { value: videoValue, unit: videoUnit } = formatBytes(videoBytesNum);

  if (variant === 'detailed') {
    return (
      <div className={`rounded-2xl bg-vault-900 border border-vault-800 p-5 space-y-4 ${className}`}>
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-3">
            <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-blue-600/20 text-blue-400">
              <HardDrive className="h-5 w-5" />
            </div>
            <div>
              <div className="flex items-center gap-2">
                <h3 className="font-semibold text-white text-sm">Telegram Cloud Storage</h3>
                <span className="flex items-center gap-1 rounded-full bg-emerald-500/10 border border-emerald-500/20 px-2 py-0.5 text-[10px] font-semibold text-emerald-400">
                  <Infinity className="h-3 w-3" /> Unlimited
                </span>
              </div>
              <p className="text-xs text-slate-400">
                All media stored 100% uncompressed via Telegram Bot API
              </p>
            </div>
          </div>

          <button
            onClick={fetchStats}
            disabled={loading}
            className="flex h-8 w-8 items-center justify-center rounded-lg bg-vault-850 hover:bg-vault-800 text-slate-400 hover:text-slate-200 transition-colors disabled:opacity-50"
            title="Refresh statistics"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} />
          </button>
        </div>

        <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5 pt-1">
          {/* Total Backed Up */}
          <div className="rounded-xl bg-vault-950 border border-vault-850 p-3">
            <span className="text-[11px] text-slate-400 block mb-1">Total Vault Size</span>
            <div className="flex items-baseline gap-1">
              <span className="text-lg font-bold text-white font-mono">{totalValue}</span>
              <span className="text-xs text-blue-400 font-semibold">{totalUnit}</span>
            </div>
            <span className="text-[10px] text-slate-500 block mt-0.5">
              {stats?.totalFiles || 0} total files
            </span>
          </div>

          {/* Photos */}
          <div className="rounded-xl bg-vault-950 border border-vault-850 p-3">
            <div className="flex items-center gap-1 text-[11px] text-slate-400 mb-1">
              <ImageIcon className="h-3 w-3 text-blue-400" />
              <span>Photos</span>
            </div>
            <div className="flex items-baseline gap-1">
              <span className="text-lg font-bold text-slate-200 font-mono">{photoValue}</span>
              <span className="text-xs text-slate-400 font-semibold">{photoUnit}</span>
            </div>
            <span className="text-[10px] text-slate-500 block mt-0.5">
              {stats?.photoCount || 0} photos
            </span>
          </div>

          {/* Videos */}
          <div className="rounded-xl bg-vault-950 border border-vault-850 p-3">
            <div className="flex items-center gap-1 text-[11px] text-slate-400 mb-1">
              <Film className="h-3 w-3 text-purple-400" />
              <span>Videos</span>
            </div>
            <div className="flex items-baseline gap-1">
              <span className="text-lg font-bold text-slate-200 font-mono">{videoValue}</span>
              <span className="text-xs text-slate-400 font-semibold">{videoUnit}</span>
            </div>
            <span className="text-[10px] text-slate-500 block mt-0.5">
              {stats?.videoCount || 0} videos
            </span>
          </div>

          {/* 19MB Chunks */}
          <div className="rounded-xl bg-vault-950 border border-vault-850 p-3">
            <div className="flex items-center gap-1 text-[11px] text-slate-400 mb-1">
              <Layers className="h-3 w-3 text-indigo-400" />
              <span>Storage Chunks</span>
            </div>
            <div className="flex items-baseline gap-1">
              <span className="text-lg font-bold text-slate-200 font-mono">{stats?.totalChunks || 0}</span>
              <span className="text-xs text-slate-400">parts</span>
            </div>
            <span className="text-[10px] text-slate-500 block mt-0.5">
              19 MB per document
            </span>
          </div>
        </div>

        {/* Per-Person Storage Breakdown */}
        {safeByUploader.length > 0 && (
          <div className="pt-3 border-t border-vault-850 space-y-2.5">
            <div className="flex items-center gap-1.5 text-xs font-semibold text-slate-300">
              <Users className="h-3.5 w-3.5 text-blue-400" />
              <span>Family Member Storage Breakdown</span>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 gap-2">
              {safeByUploader.map((u) => {
                const uBytes = Number(u?.totalBytes) || 0;
                const { value: uValue, unit: uUnit } = formatBytes(uBytes);
                const percent = totalBytesNum > 0
                  ? Math.round((uBytes / totalBytesNum) * 100)
                  : 0;

                return (
                  <div
                    key={u?.name || Math.random()}
                    className="flex items-center justify-between rounded-xl bg-vault-950/80 border border-vault-850 p-2.5 text-xs"
                  >
                    <div className="flex items-center gap-2 min-w-0">
                      <div className="flex h-7 w-7 items-center justify-center rounded-lg bg-blue-600/10 text-blue-400 shrink-0">
                        <User className="h-3.5 w-3.5" />
                      </div>
                      <div className="min-w-0">
                        <span className="font-semibold text-slate-200 block truncate">{u?.name || 'Member'}</span>
                        <span className="text-[10px] text-slate-500">{Number(u?.totalFiles) || 0} files</span>
                      </div>
                    </div>
                    <div className="text-right shrink-0">
                      <span className="font-mono font-bold text-white text-xs">{uValue} {uUnit}</span>
                      <span className="block text-[10px] text-blue-400 font-medium">{percent}% of vault</span>
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        )}
      </div>
    );
  }

  // Compact bar for header/gallery banner
  return (
    <div
      className={`flex flex-wrap items-center justify-between gap-3 rounded-2xl bg-vault-900/70 border border-vault-800/80 px-4 py-2.5 backdrop-blur-md text-xs ${className}`}
    >
      <div className="flex items-center gap-2.5 min-w-0">
        <div className="flex h-7 w-7 shrink-0 items-center justify-center rounded-lg bg-blue-600/15 text-blue-400">
          <HardDrive className="h-4 w-4" />
        </div>
        <div className="flex items-center gap-2 min-w-0">
          <div className="flex items-baseline gap-1">
            <span className="font-mono font-bold text-white text-sm">{totalValue}</span>
            <span className="font-semibold text-blue-400 text-xs">{totalUnit}</span>
          </div>
          <span className="text-slate-400 text-[11px] truncate">
            Backed Up ({stats?.totalFiles || 0} files)
          </span>
        </div>
      </div>

      <div className="flex items-center gap-2 shrink-0">
        {/* Photos pill */}
        <div className="flex items-center gap-1 rounded-lg bg-vault-950/70 border border-vault-800 px-2 py-1 text-[11px] text-slate-300">
          <ImageIcon className="h-3 w-3 text-blue-400 shrink-0" />
          <span>{stats?.photoCount || 0}</span>
          <span className="text-slate-500 hidden sm:inline font-mono">({photoValue} {photoUnit})</span>
        </div>

        {/* Videos pill */}
        <div className="flex items-center gap-1 rounded-lg bg-vault-950/70 border border-vault-800 px-2 py-1 text-[11px] text-slate-300">
          <Film className="h-3 w-3 text-purple-400 shrink-0" />
          <span>{stats?.videoCount || 0}</span>
          <span className="text-slate-500 hidden sm:inline font-mono">({videoValue} {videoUnit})</span>
        </div>

        {/* Unlimited badge */}
        <div className="flex items-center gap-1 rounded-lg bg-emerald-500/10 border border-emerald-500/20 px-2 py-1 text-[11px] font-semibold text-emerald-400">
          <Infinity className="h-3 w-3" />
          <span className="hidden xs:inline">Unlimited</span>
        </div>
      </div>
    </div>
  );
};
