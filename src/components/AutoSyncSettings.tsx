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
  RotateCw,
  Folder,
  Layers,
  Info
} from 'lucide-react';
import { NativeSyncService, DEFAULT_SYNC_CONFIG } from '../services/nativeSync';
import { AutoSyncConfig, SyncLogEntry, Album } from '../types';

interface AutoSyncSettingsProps {
  albums: Album[];
}

const COMMON_ANDROID_FOLDERS = [
  'DCIM/Camera',
  'Pictures/Screenshots',
  'Pictures/WhatsApp Images',
  'Movies/WhatsApp Video',
  'Pictures/Instagram',
  'Download'
];

export const AutoSyncSettings: React.FC<AutoSyncSettingsProps> = ({ albums }) => {
  const [isAndroid, setIsAndroid] = useState(false);
  const [config, setConfig] = useState<AutoSyncConfig>(DEFAULT_SYNC_CONFIG);
  const [logs, setLogs] = useState<SyncLogEntry[]>([]);
  const [syncing, setSyncing] = useState(false);
  const [syncMessage, setSyncMessage] = useState<string | null>(null);

  useEffect(() => {
    const isNativeAndroid = NativeSyncService.isAndroid();
    setIsAndroid(isNativeAndroid);

    NativeSyncService.getConfig().then(setConfig);
    NativeSyncService.getLogs().then(setLogs);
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
              const selected = config.watchedFolders.includes(folder);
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
            {albums.map(a => (
              <option key={a.id} value={a.name}>{a.name}</option>
            ))}
          </select>
        </div>

        {/* Sync Now Action */}
        <div className="pt-3 border-t border-vault-850 flex flex-col sm:flex-row items-center justify-between gap-3">
          <div className="text-xs text-slate-400 flex items-center gap-1.5">
            <Clock className="h-3.5 w-3.5" />
            <span>
              Last Synced:{' '}
              {config.lastSyncAt ? new Date(config.lastSyncAt).toLocaleString() : 'Never'}
            </span>
          </div>

          <button
            onClick={handleSyncNow}
            disabled={syncing}
            className="w-full sm:w-auto flex items-center justify-center gap-2 rounded-xl bg-blue-600 hover:bg-blue-500 px-4 py-2 text-xs font-semibold text-white shadow-lg shadow-blue-600/20 transition-all disabled:opacity-50"
          >
            <RotateCw className={`h-3.5 w-3.5 ${syncing ? 'animate-spin' : ''}`} />
            <span>{syncing ? 'Syncing...' : 'Sync Now'}</span>
          </button>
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
        {logs.length === 0 ? (
          <p className="text-xs text-slate-500 py-4 text-center">No recent sync activity logged</p>
        ) : (
          <div className="max-h-56 overflow-y-auto space-y-2 pr-1">
            {logs.map((log, i) => (
              <div
                key={i}
                className="flex items-center justify-between rounded-lg bg-vault-950 border border-vault-850 p-2.5 text-xs"
              >
                <div className="min-w-0 pr-2">
                  <p className="font-mono text-slate-200 truncate">{log.fileName}</p>
                  <span className="text-[10px] text-slate-500">
                    {new Date(log.timestamp).toLocaleTimeString()}
                  </span>
                </div>
                <div className="shrink-0">
                  {log.status === 'synced' ? (
                    <span className="flex items-center gap-1 rounded bg-emerald-500/10 border border-emerald-500/20 px-2 py-0.5 text-[10px] font-medium text-emerald-400">
                      <CheckCircle className="h-3 w-3" /> Synced
                    </span>
                  ) : log.status === 'duplicate_skipped' ? (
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
    </div>
  );
};
