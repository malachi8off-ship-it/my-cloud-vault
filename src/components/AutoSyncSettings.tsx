import React, { useState, useEffect } from 'react';
import {
  Smartphone,
  Wifi,
  Zap,
  FolderSync,
  Clock,
  CheckCircle,
  AlertCircle,
  Play,
  Pause,
  RotateCw,
  Folder,
  Layers,
  Info,
  Wrench,
  FolderTree
} from 'lucide-react';
import { NativeSyncService, DEFAULT_SYNC_CONFIG } from '../services/nativeSync';
import { AutoSyncConfig, SyncLogEntry, Album } from '../types';
import { ApiClient } from '../services/api';

interface AutoSyncSettingsProps {
  albums: Album[];
  onRefreshAlbums?: () => void;
}

const COMMON_ANDROID_FOLDERS = [
  'DCIM/Camera',
  'Pictures/Screenshots',
  'Pictures/WhatsApp Images',
  'Movies/WhatsApp Video',
  'Pictures/Instagram',
  'Download'
];

export const AutoSyncSettings: React.FC<AutoSyncSettingsProps> = ({ albums, onRefreshAlbums }) => {
  const [isAndroid, setIsAndroid] = useState(false);
  const [config, setConfig] = useState<AutoSyncConfig>(DEFAULT_SYNC_CONFIG);
  const [logs, setLogs] = useState<SyncLogEntry[]>([]);
  const [syncing, setSyncing] = useState(false);
  const [syncMessage, setSyncMessage] = useState<string | null>(null);
  const [lastSyncedTime, setLastSyncedTime] = useState<number>(0);
  const [isPaused, setIsPaused] = useState<boolean>(false);

  // Repair / Backfill State
  const [repairing, setRepairing] = useState(false);
  const [repairProgress, setRepairProgress] = useState<{ current: number; total: number; message: string } | null>(null);
  const [repairResult, setRepairResult] = useState<string | null>(null);

  // Auto-Organize Albums State
  const [organizing, setOrganizing] = useState(false);
  const [organizeResult, setOrganizeResult] = useState<string | null>(null);

  const safeAlbums = Array.isArray(albums) ? albums : [];
  const safeWatchedFolders = Array.isArray(config?.watchedFolders) ? config.watchedFolders : [];
  const safeLogs = Array.isArray(logs) ? logs : [];

  const formatLastSynced = (timestampOrIso: any): string => {
    if (!timestampOrIso) return 'Never';
    try {
      const d = typeof timestampOrIso === 'number'
        ? new Date(timestampOrIso)
        : new Date(String(timestampOrIso));
      if (isNaN(d.getTime()) || d.getTime() <= 0) return 'Never';

      const dateStr = d.toLocaleDateString(undefined, { month: 'short', day: 'numeric' });
      const timeStr = d.toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' });
      return `${dateStr} at ${timeStr}`;
    } catch {
      return 'Never';
    }
  };

  const refreshSyncStatus = async () => {
    try {
      const cfg = await NativeSyncService.getConfig();
      if (cfg) {
        setConfig({
          ...DEFAULT_SYNC_CONFIG,
          ...cfg,
          watchedFolders: Array.isArray(cfg.watchedFolders) ? cfg.watchedFolders : DEFAULT_SYNC_CONFIG.watchedFolders
        });
      }
      const status = await NativeSyncService.getStatus();
      if (status && status.lastSyncedAt) {
        setLastSyncedTime(Number(status.lastSyncedAt) || 0);
      } else if (cfg && cfg.lastSyncAt) {
        setLastSyncedTime(Number(cfg.lastSyncAt) || 0);
      }
      setIsPaused(!!status?.isPaused);
      const lg = await NativeSyncService.getLogs();
      setLogs(Array.isArray(lg) ? lg : []);
    } catch (e) {
      console.warn('Failed to refresh sync status:', e);
    }
  };

  useEffect(() => {
    const isNativeAndroid = NativeSyncService.isAndroid();
    setIsAndroid(isNativeAndroid);
    refreshSyncStatus();

    const onFocus = () => {
      refreshSyncStatus();
    };
    window.addEventListener('focus', onFocus);

    // Poll status periodically (every 5s)
    const interval = setInterval(refreshSyncStatus, 5000);

    return () => {
      window.removeEventListener('focus', onFocus);
      clearInterval(interval);
    };
  }, []);

  const handleToggleEnable = async () => {
    const updated = { ...config, enabled: !config.enabled };
    setConfig(updated);
    await NativeSyncService.saveConfig(updated);
  };

  const handleToggleWifi = async () => {
    const updated = { ...config, wifiOnly: !config.wifiOnly };
    setConfig(updated);
    await NativeSyncService.saveConfig(updated);
  };

  const handleToggleCharging = async () => {
    const updated = { ...config, chargingOnly: !config.chargingOnly };
    setConfig(updated);
    await NativeSyncService.saveConfig(updated);
  };

  const handleFolderToggle = async (folder: string) => {
    const currentFolders = [...config.watchedFolders];
    const index = currentFolders.indexOf(folder);
    if (index > -1) {
      currentFolders.splice(index, 1);
    } else {
      currentFolders.push(folder);
    }
    const updated = { ...config, watchedFolders: currentFolders };
    setConfig(updated);
    await NativeSyncService.saveConfig(updated);
  };

  const handleSyncNow = async () => {
    setSyncing(true);
    setSyncMessage(null);
    try {
      const res = await NativeSyncService.triggerSyncNow();
      setSyncMessage(res.message);
      const updatedLogs = await NativeSyncService.getLogs();
      setLogs(updatedLogs);
      const updatedConfig = await NativeSyncService.getConfig();
      setConfig(updatedConfig);
    } finally {
      setSyncing(false);
    }
  };

  const handleRunRepair = async () => {
    setRepairing(true);
    setRepairResult(null);
    setRepairProgress({ current: 0, total: 0, message: 'Scanning local device media...' });

    try {
      const res = await NativeSyncService.runLocalRepair((progress) => {
        setRepairProgress({
          current: progress.current,
          total: progress.total,
          message: progress.message || `Repairing: ${progress.current}/${progress.total}`
        });
      });
      setRepairResult(res.message || `Repair finished: ${res.repairedCount || 0} items updated.`);
      if (onRefreshAlbums) onRefreshAlbums();
    } catch (err: any) {
      setRepairResult(`Repair failed: ${err.message || 'Unknown error'}`);
    } finally {
      setRepairing(false);
    }
  };

  const handleAutoOrganize = async () => {
    setOrganizing(true);
    setOrganizeResult(null);

    try {
      const res = await ApiClient.fetchWithAuth('/api/albums/organize-existing', {
        method: 'POST'
      });
      if (!res.ok) {
        const errJson = await res.json().catch(() => ({}));
        throw new Error((errJson as any)?.error || 'Auto-organize failed');
      }
      const data = await res.json() as any;
      setOrganizeResult(data.message || `Organized ${data.organizedCount || 0} media items into albums.`);
      if (onRefreshAlbums) onRefreshAlbums();
    } catch (err: any) {
      setOrganizeResult(`Organize failed: ${err.message || 'Unknown error'}`);
    } finally {
      setOrganizing(false);
    }
  };

  return (
    <div className="space-y-6">
      {/* Platform Status Badge */}
      <div className="rounded-2xl bg-vault-900 border border-vault-800 p-5 space-y-4">
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-3">
            <div className={`flex h-10 w-10 items-center justify-center rounded-xl ${
              isAndroid ? 'bg-emerald-600/20 text-emerald-400' : 'bg-blue-600/20 text-blue-400'
            }`}>
              <Smartphone className="h-5 w-5" />
            </div>
            <div>
              <h3 className="font-semibold text-white text-sm">
                Android WorkManager Background Auto-Sync
              </h3>
              <p className="text-xs text-slate-400">
                {isAndroid
                  ? 'Running inside Capacitor Android APK'
                  : 'Web Browser Mode (Active background sync requires Android APK)'}
              </p>
            </div>
          </div>

          {isAndroid && (
            <button
              onClick={handleToggleEnable}
              className={`relative inline-flex h-6 w-11 items-center rounded-full transition-colors ${
                config.enabled ? 'bg-blue-600' : 'bg-vault-800'
              }`}
            >
              <span
                className={`inline-block h-4 w-4 transform rounded-full bg-white transition-transform ${
                  config.enabled ? 'translate-x-6' : 'translate-x-1'
                }`}
              />
            </button>
          )}
        </div>

        {!isAndroid && (
          <div className="rounded-xl bg-vault-950 border border-vault-850 p-3.5 flex items-start gap-2.5 text-xs text-slate-300">
            <Info className="h-4 w-4 text-blue-400 shrink-0 mt-0.5" />
            <div>
              <p className="font-medium text-slate-200">How Native Auto-Sync Works:</p>
              <p className="text-slate-400 mt-0.5 leading-relaxed">
                When compiled into the sideloadable Android APK (`./gradlew assembleDebug`), the app registers an Android 
                <span className="text-blue-400 font-mono"> WorkManager</span> periodic worker that scans your DCIM camera roll 
                in the background every 15 minutes, checks for duplicates, and uploads new 19 MB chunks even when the app is completely closed.
              </p>
            </div>
          </div>
        )}

        {/* Sync Controls & Constraints */}
        <div className="pt-2 space-y-3">
          {/* Wi-Fi Only Toggle */}
          <div className="flex items-center justify-between p-3 rounded-xl bg-vault-950 border border-vault-850">
            <div className="flex items-center gap-2.5">
              <Wifi className="h-4 w-4 text-blue-400" />
              <div>
                <span className="text-xs font-medium text-slate-200">Wi-Fi Only</span>
                <p className="text-[11px] text-slate-500">Only upload camera roll when connected to Wi-Fi</p>
              </div>
            </div>
            <button
              onClick={handleToggleWifi}
              className={`relative inline-flex h-5 w-9 items-center rounded-full transition-colors ${
                config.wifiOnly ? 'bg-blue-600' : 'bg-vault-800'
              }`}
            >
              <span
                className={`inline-block h-3 w-3 transform rounded-full bg-white transition-transform ${
                  config.wifiOnly ? 'translate-x-5' : 'translate-x-1'
                }`}
              />
            </button>
          </div>

          {/* Charging Only Toggle */}
          <div className="flex items-center justify-between p-3 rounded-xl bg-vault-950 border border-vault-850">
            <div className="flex items-center gap-2.5">
              <Zap className="h-4 w-4 text-amber-400" />
              <div>
                <span className="text-xs font-medium text-slate-200">Only While Charging</span>
                <p className="text-[11px] text-slate-500">Preserve battery life by uploading when plugged in</p>
              </div>
            </div>
            <button
              onClick={handleToggleCharging}
              className={`relative inline-flex h-5 w-9 items-center rounded-full transition-colors ${
                config.chargingOnly ? 'bg-blue-600' : 'bg-vault-800'
              }`}
            >
              <span
                className={`inline-block h-3 w-3 transform rounded-full bg-white transition-transform ${
                  config.chargingOnly ? 'translate-x-5' : 'translate-x-1'
                }`}
              />
            </button>
          </div>
        </div>

        {/* Watched Folders Picker */}
        <div className="pt-2">
          <label className="block text-xs font-semibold text-slate-300 mb-2">
            Watched Device Media Folders
          </label>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
            {COMMON_ANDROID_FOLDERS.map(folder => {
              const selected = safeWatchedFolders.includes(folder);
              return (
                <button
                  key={folder}
                  type="button"
                  onClick={() => handleFolderToggle(folder)}
                  className={`flex items-center justify-between p-2.5 rounded-xl border text-xs text-left transition-all ${
                    selected
                      ? 'bg-blue-600/15 border-blue-500/40 text-blue-300'
                      : 'bg-vault-950 border-vault-850 text-slate-400 hover:text-slate-200'
                  }`}
                >
                  <span className="flex items-center gap-2 truncate">
                    <Folder className="h-3.5 w-3.5 shrink-0" />
                    <span className="truncate">{folder}</span>
                  </span>
                  <div
                    className={`h-4 w-4 rounded-md border flex items-center justify-center shrink-0 ${
                      selected ? 'border-blue-500 bg-blue-600 text-white' : 'border-vault-700'
                    }`}
                  >
                    {selected && <CheckCircle className="h-3 w-3" />}
                  </div>
                </button>
              );
            })}
          </div>
        </div>

        {/* Target Album Selection */}
        <div className="pt-2">
          <label className="block text-xs font-semibold text-slate-300 mb-2">
            Target Sync Album
          </label>
          <select
            value={config.targetAlbumName}
            onChange={async (e) => {
              const updated = { ...config, targetAlbumName: e.target.value };
              setConfig(updated);
              await NativeSyncService.saveConfig(updated);
            }}
            className="w-full rounded-xl bg-vault-950 border border-vault-800 px-3 py-2 text-xs text-slate-200 focus:outline-none focus:border-blue-500"
          >
            <option value="Camera Roll">Default (Camera Roll)</option>
            {safeAlbums.map(a => (
              <option key={a.id} value={a.name}>{a.name}</option>
            ))}
          </select>
        </div>

        {/* Sync Controls & Last Synced Action */}
        <div className="pt-3 border-t border-vault-850 flex flex-col sm:flex-row items-center justify-between gap-3">
          <div className="text-xs text-slate-400 flex items-center gap-1.5">
            <Clock className="h-3.5 w-3.5" />
            <span>
              Last Synced: {formatLastSynced(lastSyncedTime || config?.lastSyncAt)}
            </span>
          </div>

          <div className="flex items-center gap-2 w-full sm:w-auto">
            {isAndroid && (
              isPaused ? (
                <button
                  onClick={async () => {
                    await NativeSyncService.resumeSync();
                    setIsPaused(false);
                    refreshSyncStatus();
                  }}
                  className="flex-1 sm:flex-none flex items-center justify-center gap-1.5 rounded-xl bg-emerald-600 hover:bg-emerald-500 px-3 py-2 text-xs font-semibold text-white transition-all shadow-sm"
                >
                  <Play className="h-3.5 w-3.5" />
                  <span>Resume Sync</span>
                </button>
              ) : (
                <button
                  onClick={async () => {
                    await NativeSyncService.pauseSync();
                    setIsPaused(true);
                    refreshSyncStatus();
                  }}
                  className="flex-1 sm:flex-none flex items-center justify-center gap-1.5 rounded-xl bg-vault-800 hover:bg-vault-750 border border-vault-700 px-3 py-2 text-xs font-semibold text-amber-400 transition-all shadow-sm"
                >
                  <Pause className="h-3.5 w-3.5" />
                  <span>Pause</span>
                </button>
              )
            )}

            <button
              onClick={handleSyncNow}
              disabled={syncing}
              className="flex-1 sm:flex-none flex items-center justify-center gap-2 rounded-xl bg-blue-600 hover:bg-blue-500 px-4 py-2 text-xs font-semibold text-white shadow-lg shadow-blue-600/20 transition-all disabled:opacity-50"
            >
              <RotateCw className={`h-3.5 w-3.5 ${syncing ? 'animate-spin' : ''}`} />
              <span>{syncing ? 'Syncing...' : 'Sync Now'}</span>
            </button>
          </div>
        </div>

        {syncMessage && (
          <div className="rounded-xl bg-blue-600/10 border border-blue-500/20 p-2.5 text-xs text-blue-300">
            {syncMessage}
          </div>
        )}
      </div>

      {/* Sync Activity Log */}
      <div className="rounded-2xl bg-vault-900 border border-vault-800 p-5 space-y-3">
        <h4 className="font-semibold text-white text-sm">Recent Sync Activity Log</h4>
        {safeLogs.length === 0 ? (
          <p className="text-xs text-slate-500 py-4 text-center">No recent sync activity logged</p>
        ) : (
          <div className="max-h-56 overflow-y-auto space-y-2 pr-1">
            {safeLogs.map((log, i) => (
              <div
                key={i}
                className="flex items-center justify-between rounded-lg bg-vault-950 border border-vault-850 p-2.5 text-xs"
              >
                <div className="min-w-0 pr-2">
                  <p className="font-mono text-slate-200 truncate">{log?.fileName || 'Media file'}</p>
                  <span className="text-[10px] text-slate-500">
                    {log?.timestamp ? new Date(log.timestamp).toLocaleTimeString() : ''}
                  </span>
                </div>
                <div className="shrink-0">
                  {log?.status === 'synced' ? (
                    <span className="flex items-center gap-1 rounded bg-emerald-500/10 border border-emerald-500/20 px-2 py-0.5 text-[10px] font-medium text-emerald-400">
                      <CheckCircle className="h-3 w-3" /> Synced
                    </span>
                  ) : log?.status === 'duplicate_skipped' ? (
                    <span className="rounded bg-slate-500/10 border border-slate-500/20 px-2 py-0.5 text-[10px] font-medium text-slate-400">
                      Skipped
                    </span>
                  ) : (
                    <span className="flex items-center gap-1 rounded bg-red-500/10 border border-red-500/20 px-2 py-0.5 text-[10px] font-medium text-red-400">
                      <AlertCircle className="h-3 w-3" /> Error
                    </span>
                  )}
                </div>
              </div>
            ))}
          </div>
        )}
      </div>

      {/* Cloud & Device Maintenance Tools */}
      <div className="rounded-2xl bg-vault-900 border border-vault-800 p-5 space-y-4">
        <div className="flex items-center gap-3">
          <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-amber-600/20 text-amber-400">
            <Wrench className="h-5 w-5" />
          </div>
          <div>
            <h3 className="font-semibold text-white text-sm">Vault Repair & Folder Organization</h3>
            <p className="text-xs text-slate-400">
              Backfill missing thumbnails, synchronize device folder names, and auto-group albums
            </p>
          </div>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-3 pt-2">
          {/* Tool 1: Local Device Thumbnail & Folder Repair (Android) */}
          <div className="rounded-xl bg-vault-950 border border-vault-850 p-4 flex flex-col justify-between space-y-3">
            <div>
              <div className="flex items-center gap-2 text-white font-medium text-xs">
                <Smartphone className="h-4 w-4 text-blue-400" />
                <span>Repair Missing Thumbnails & Sync Device Folders</span>
              </div>
              <p className="text-[11px] text-slate-400 mt-1 leading-relaxed">
                Matches cloud files lacking thumbnails or folder tags against your local Android MediaStore. Generates instant 200px previews and tags photos with their original phone folders (Camera, Screenshots, WhatsApp).
              </p>
            </div>

            {repairProgress && (
              <div className="space-y-1.5 pt-1">
                <div className="flex justify-between text-[11px] text-slate-300">
                  <span className="truncate max-w-[200px]">{repairProgress.message}</span>
                  <span>{repairProgress.total > 0 ? `${Math.round((repairProgress.current / repairProgress.total) * 100)}%` : ''}</span>
                </div>
                <div className="h-1.5 w-full rounded-full bg-vault-800 overflow-hidden">
                  <div
                    className="h-full bg-blue-500 transition-all duration-300"
                    style={{ width: `${repairProgress.total > 0 ? (repairProgress.current / repairProgress.total) * 100 : 0}%` }}
                  />
                </div>
              </div>
            )}

            {repairResult && (
              <p className="text-[11px] text-emerald-400 bg-emerald-500/10 border border-emerald-500/20 rounded-lg p-2">
                {repairResult}
              </p>
            )}

            <button
              onClick={handleRunRepair}
              disabled={repairing || !isAndroid}
              className="w-full flex items-center justify-center gap-2 rounded-xl bg-vault-800 hover:bg-vault-750 disabled:opacity-50 text-xs font-semibold text-white py-2 transition-colors shadow-sm"
            >
              <RotateCw className={`h-3.5 w-3.5 ${repairing ? 'animate-spin' : ''}`} />
              <span>{repairing ? 'Repairing Metadata...' : isAndroid ? 'Repair From Device Media' : 'Available on Android APK'}</span>
            </button>
          </div>

          {/* Tool 2: Cloud Auto-Organize Albums (Web & Android) */}
          <div className="rounded-xl bg-vault-950 border border-vault-850 p-4 flex flex-col justify-between space-y-3">
            <div>
              <div className="flex items-center gap-2 text-white font-medium text-xs">
                <FolderTree className="h-4 w-4 text-purple-400" />
                <span>Auto-Organize Cloud Folders</span>
              </div>
              <p className="text-[11px] text-slate-400 mt-1 leading-relaxed">
                Scans existing media on Cloudflare D1 without albums. Automatically sorts them into smart albums based on filenames: Screenshots, WhatsApp, Camera Roll, and Manual Uploads.
              </p>
            </div>

            {organizeResult && (
              <p className="text-[11px] text-emerald-400 bg-emerald-500/10 border border-emerald-500/20 rounded-lg p-2">
                {organizeResult}
              </p>
            )}

            <button
              onClick={handleAutoOrganize}
              disabled={organizing}
              className="w-full flex items-center justify-center gap-2 rounded-xl bg-vault-800 hover:bg-vault-750 disabled:opacity-50 text-xs font-semibold text-white py-2 transition-colors shadow-sm"
            >
              <FolderSync className={`h-3.5 w-3.5 ${organizing ? 'animate-spin' : ''}`} />
              <span>{organizing ? 'Organizing Folders...' : 'Auto-Organize Cloud Folders'}</span>
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
