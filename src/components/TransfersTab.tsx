import React, { useState, useEffect } from 'react';
import {
  UploadCloud,
  Download,
  RotateCw,
  CheckCircle,
  AlertCircle,
  Pause,
  Play,
  X,
  Smartphone,
  Layers,
  ArrowUpCircle,
  Wifi,
  Trash2
} from 'lucide-react';
import { useTransfer } from '../hooks/useTransfer';
import { NativeSyncService, LiveSyncProgress } from '../services/nativeSync';

function formatBytes(bytes: number, decimals = 2): string {
  if (!bytes || bytes === 0) return '0 B';
  const k = 1024;
  const dm = decimals < 0 ? 0 : decimals;
  const sizes = ['B', 'KB', 'MB', 'GB', 'TB'];
  const i = Math.floor(Math.log(bytes) / Math.log(k));
  return `${parseFloat((bytes / Math.pow(k, i)).toFixed(dm))} ${sizes[i]}`;
}

export const TransfersTab: React.FC = () => {
  const {
    transfers,
    pauseTransfer,
    resumeTransfer,
    cancelTransfer,
    cancelAllManualUploads,
    clearCompleted,
    aggregateSpeed
  } = useTransfer();

  const [confirmClearAll, setConfirmClearAll] = useState(false);

  const [activeTabSection, setActiveTabSection] = useState<'all' | 'uploads' | 'sync' | 'downloads'>('all');
  const [liveSync, setLiveSync] = useState<LiveSyncProgress>({
    isSyncing: false,
    isPaused: false,
    lastSyncedAt: 0,
    statusText: 'Idle',
    currentFileName: '',
    currentIndex: 0,
    totalFiles: 0,
    bytesUploaded: 0,
    totalBytes: 0,
    percent: 0
  });
  const [isAndroid, setIsAndroid] = useState(false);

  useEffect(() => {
    setIsAndroid(NativeSyncService.isAndroid());

    const update = async () => {
      try {
        const prog = await NativeSyncService.getLiveProgress();
        setLiveSync(prog);
      } catch (e) {
        // Not on Android or not active
      }
    };
    update();

    // Poll live native sync progress every 1.5 seconds
    const interval = setInterval(update, 1500);

    return () => clearInterval(interval);
  }, []);

  const handlePauseSync = async () => {
    await NativeSyncService.pauseSync();
    const prog = await NativeSyncService.getLiveProgress();
    setLiveSync(prog);
  };

  const handleResumeSync = async () => {
    await NativeSyncService.resumeSync();
    const prog = await NativeSyncService.getLiveProgress();
    setLiveSync(prog);
  };

  const handleStopSync = async () => {
    await NativeSyncService.stopSync();
    const prog = await NativeSyncService.getLiveProgress();
    setLiveSync(prog);
  };

  const manualUploads = transfers.filter(t => t.type === 'upload');
  const downloads = transfers.filter(t => t.type === 'download');
  const activeCount = transfers.filter(t => t.status === 'running' || t.status === 'queued').length + (liveSync.isSyncing ? 1 : 0);

  return (
    <div className="max-w-5xl mx-auto px-4 py-6 space-y-6">
      {/* Top Header Card */}
      <div className="rounded-2xl bg-vault-900 border border-vault-800 p-6 flex flex-col md:flex-row md:items-center justify-between gap-4">
        <div>
          <div className="flex items-center gap-3">
            <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-blue-600/20 text-blue-500">
              <ArrowUpCircle className="h-6 w-6" />
            </div>
            <div>
              <h2 className="text-xl font-bold text-white">Transfers & Background Sync</h2>
              <p className="text-xs text-slate-400">
                Monitor manual uploads, native Android background auto-sync, and active downloads
              </p>
            </div>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2 self-end md:self-center">
          {aggregateSpeed > 0 && (
            <div className="rounded-xl bg-vault-950 border border-vault-850 px-3 py-1.5 text-xs font-mono text-blue-400 flex items-center gap-1.5">
              <RotateCw className="h-3 w-3 animate-spin text-blue-400" />
              <span>{formatBytes(aggregateSpeed)}/s</span>
            </div>
          )}
          {transfers.some(t => t.status === 'completed' || t.status === 'error') && (
            <button
              onClick={clearCompleted}
              className="flex items-center gap-1.5 rounded-xl bg-vault-800 hover:bg-vault-750 px-3 py-1.5 text-xs font-medium text-slate-300 transition-colors"
            >
              <Trash2 className="h-3.5 w-3.5" />
              <span>Clear Inactive</span>
            </button>
          )}
          {manualUploads.length > 0 && (
            confirmClearAll ? (
              <div className="flex items-center gap-1.5">
                <button
                  onClick={async () => {
                    await cancelAllManualUploads();
                    setConfirmClearAll(false);
                  }}
                  className="flex items-center gap-1.5 rounded-xl bg-red-600 hover:bg-red-500 px-3 py-1.5 text-xs font-semibold text-white shadow-sm transition-colors"
                >
                  <X className="h-3.5 w-3.5" />
                  <span>Confirm Clear All?</span>
                </button>
                <button
                  onClick={() => setConfirmClearAll(false)}
                  className="rounded-xl bg-vault-800 hover:bg-vault-750 px-2.5 py-1.5 text-xs text-slate-300 transition-colors"
                >
                  Keep
                </button>
              </div>
            ) : (
              <button
                onClick={() => setConfirmClearAll(true)}
                className="flex items-center gap-1.5 rounded-xl bg-red-600/15 hover:bg-red-600/25 border border-red-500/30 px-3 py-1.5 text-xs font-semibold text-red-400 transition-colors"
              >
                <X className="h-3.5 w-3.5" />
                <span>Cancel &amp; Clear All</span>
              </button>
            )
          )}
        </div>
      </div>

      {/* Filter Tabs */}
      <div className="flex items-center gap-2 border-b border-vault-800 pb-2">
        <button
          onClick={() => setActiveTabSection('all')}
          className={`rounded-xl px-4 py-2 text-xs font-semibold transition-colors ${
            activeTabSection === 'all'
              ? 'bg-blue-600 text-white shadow-md shadow-blue-600/20'
              : 'text-slate-400 hover:text-slate-200 hover:bg-vault-900'
          }`}
        >
          All Activity ({transfers.length + (liveSync.active ? 1 : 0)})
        </button>
        <button
          onClick={() => setActiveTabSection('uploads')}
          className={`rounded-xl px-4 py-2 text-xs font-semibold transition-colors ${
            activeTabSection === 'uploads'
              ? 'bg-blue-600 text-white shadow-md shadow-blue-600/20'
              : 'text-slate-400 hover:text-slate-200 hover:bg-vault-900'
          }`}
        >
          Manual Uploads ({manualUploads.length})
        </button>
        <button
          onClick={() => setActiveTabSection('sync')}
          className={`rounded-xl px-4 py-2 text-xs font-semibold transition-colors ${
            activeTabSection === 'sync'
              ? 'bg-blue-600 text-white shadow-md shadow-blue-600/20'
              : 'text-slate-400 hover:text-slate-200 hover:bg-vault-900'
          }`}
        >
          Android Auto-Sync {liveSync.isSyncing && <span className="ml-1.5 inline-block h-2 w-2 rounded-full bg-emerald-400 animate-pulse" />}
        </button>
        <button
          onClick={() => setActiveTabSection('downloads')}
          className={`rounded-xl px-4 py-2 text-xs font-semibold transition-colors ${
            activeTabSection === 'downloads'
              ? 'bg-blue-600 text-white shadow-md shadow-blue-600/20'
              : 'text-slate-400 hover:text-slate-200 hover:bg-vault-900'
          }`}
        >
          Downloads & Restores ({downloads.length})
        </button>
      </div>

      {/* Section 1: Android Background Auto-Sync Live Worker */}
      {(activeTabSection === 'all' || activeTabSection === 'sync') && (
        <div className="rounded-2xl bg-vault-900 border border-vault-800 p-5 space-y-4">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div className="flex items-center gap-3">
              <div className={`flex h-9 w-9 items-center justify-center rounded-xl ${
                liveSync.isSyncing
                  ? 'bg-emerald-600/20 text-emerald-400'
                  : liveSync.isPaused
                  ? 'bg-amber-600/20 text-amber-400'
                  : 'bg-slate-800 text-slate-400'
              }`}>
                <Smartphone className="h-5 w-5" />
              </div>
              <div>
                <h3 className="font-semibold text-white text-sm">Native Android Background Auto-Sync</h3>
                <p className="text-xs text-slate-400">
                  {liveSync.isSyncing
                    ? `Active: ${liveSync.currentFileName || liveSync.statusText}`
                    : liveSync.isPaused
                    ? 'Paused — Tap Resume to continue backup'
                    : isAndroid
                    ? (liveSync.statusText || 'Idle — All local camera-roll files up to date')
                    : 'Web Browser Mode (Active auto-sync requires Android APK)'}
                </p>
              </div>
            </div>

            <div className="flex items-center gap-2 self-start sm:self-auto">
              {liveSync.isSyncing ? (
                <>
                  <span className="flex items-center gap-1.5 rounded-full bg-emerald-500/10 border border-emerald-500/20 px-2.5 py-1 text-xs font-medium text-emerald-400 animate-pulse">
                    <RotateCw className="h-3 w-3 animate-spin" />
                    Syncing ({liveSync.currentIndex}/{liveSync.totalFiles})
                  </span>
                  <button
                    onClick={handlePauseSync}
                    className="flex items-center gap-1 rounded-xl bg-vault-800 hover:bg-vault-750 border border-vault-700 px-2.5 py-1 text-xs font-medium text-amber-400 transition-colors"
                    title="Pause Background Sync"
                  >
                    <Pause className="h-3 w-3" />
                    <span>Pause</span>
                  </button>
                  <button
                    onClick={handleStopSync}
                    className="flex items-center gap-1 rounded-xl bg-vault-800 hover:bg-red-500/20 border border-vault-700 px-2.5 py-1 text-xs font-medium text-slate-400 hover:text-red-400 transition-colors"
                    title="Stop Background Sync"
                  >
                    <X className="h-3 w-3" />
                    <span>Stop</span>
                  </button>
                </>
              ) : liveSync.isPaused ? (
                <>
                  <span className="rounded-full bg-amber-500/10 border border-amber-500/20 px-2.5 py-1 text-xs font-medium text-amber-400">
                    Paused
                  </span>
                  <button
                    onClick={handleResumeSync}
                    className="flex items-center gap-1 rounded-xl bg-emerald-600 hover:bg-emerald-500 px-3 py-1 text-xs font-medium text-white transition-colors shadow-sm"
                  >
                    <Play className="h-3 w-3" />
                    <span>Resume</span>
                  </button>
                </>
              ) : (
                <span className="rounded-full bg-vault-800 border border-vault-750 px-2.5 py-1 text-xs text-slate-400">
                  Standby
                </span>
              )}
            </div>
          </div>

          {liveSync.isSyncing && (
            <div className="rounded-xl bg-vault-950 border border-vault-850 p-4 space-y-3">
              <div className="flex items-center justify-between text-xs">
                <span className="font-mono text-slate-200 truncate max-w-[280px]">
                  {liveSync.currentFileName || 'Processing camera roll...'}
                </span>
                <span className="text-slate-400 font-mono">
                  {formatBytes(liveSync.bytesUploaded)} / {formatBytes(liveSync.totalBytes)}
                </span>
              </div>
              <div className="h-2 w-full rounded-full bg-vault-800 overflow-hidden">
                <div
                  className="h-full bg-emerald-500 transition-all duration-300"
                  style={{
                    width: `${liveSync.totalBytes > 0 ? Math.min(100, Math.round((liveSync.bytesUploaded / liveSync.totalBytes) * 100)) : liveSync.percent || 0}%`
                  }}
                />
              </div>
              <div className="flex items-center justify-between text-[11px] text-slate-500">
                <span>{liveSync.statusText}</span>
                <span>File {liveSync.currentIndex} of {liveSync.totalFiles} ({liveSync.percent}%)</span>
              </div>
            </div>
          )}
        </div>
      )}

      {/* Section 2: Manual Uploads */}
      {(activeTabSection === 'all' || activeTabSection === 'uploads') && (
        <div className="rounded-2xl bg-vault-900 border border-vault-800 p-5 space-y-4">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-3">
              <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-blue-600/20 text-blue-400">
                <UploadCloud className="h-5 w-5" />
              </div>
              <div>
                <h3 className="font-semibold text-white text-sm">Manual Uploads Queue</h3>
                <p className="text-xs text-slate-400">Direct chunked uploads to Cloudflare / Telegram</p>
              </div>
            </div>
            <span className="text-xs text-slate-400 font-medium">
              {manualUploads.length} files
            </span>
          </div>

          {manualUploads.length === 0 ? (
            <div className="rounded-xl bg-vault-950/60 border border-dashed border-vault-850 p-6 text-center text-xs text-slate-500">
              No manual uploads in queue
            </div>
          ) : (
            <div className="space-y-2.5">
              {manualUploads.map(task => {
                const percent = task.totalBytes > 0 ? Math.round((task.progressBytes / task.totalBytes) * 100) : 0;
                return (
                  <div
                    key={task.id}
                    className="rounded-xl bg-vault-950 border border-vault-850 p-3.5 space-y-2.5"
                  >
                    <div className="flex items-center justify-between text-xs">
                      <div className="min-w-0 pr-3">
                        <p className="font-mono text-slate-200 truncate">{task.fileName}</p>
                        <div className="flex items-center gap-2 text-[11px] text-slate-400 mt-0.5">
                          <span>{formatBytes(task.progressBytes)} / {formatBytes(task.totalBytes)}</span>
                          {task.uploadedBy && (
                            <span className="rounded bg-vault-800 px-1.5 py-0.2 text-[10px] text-slate-300">
                              {task.uploadedBy}
                            </span>
                          )}
                          {task.speedBytesPerSec > 0 && (
                            <span className="text-blue-400 font-mono">
                              {formatBytes(task.speedBytesPerSec)}/s
                            </span>
                          )}
                        </div>
                      </div>

                      <div className="flex items-center gap-2 shrink-0">
                        {task.status === 'completed' && (
                          <span className="flex items-center gap-1 rounded bg-emerald-500/10 border border-emerald-500/20 px-2 py-0.5 text-xs text-emerald-400">
                            <CheckCircle className="h-3.5 w-3.5" /> Done
                          </span>
                        )}
                        {task.status === 'error' && (
                          <span className="flex items-center gap-1 rounded bg-red-500/10 border border-red-500/20 px-2 py-0.5 text-xs text-red-400">
                            <AlertCircle className="h-3.5 w-3.5" /> Error
                          </span>
                        )}
                        {task.status === 'paused' && (
                          <span className="flex items-center gap-1 rounded bg-amber-500/10 border border-amber-500/20 px-2 py-0.5 text-xs text-amber-400">
                            <Pause className="h-3.5 w-3.5" /> Paused
                          </span>
                        )}
                        {task.status === 'running' && (
                          <button
                            onClick={() => pauseTransfer(task.id)}
                            className="p-1.5 rounded-lg bg-vault-800 hover:bg-vault-750 text-slate-300 transition-colors"
                            title="Pause"
                          >
                            <Pause className="h-3.5 w-3.5" />
                          </button>
                        )}
                        {task.status === 'paused' && (
                          <button
                            onClick={() => resumeTransfer(task.id)}
                            className="p-1.5 rounded-lg bg-vault-800 hover:bg-vault-750 text-blue-400 transition-colors"
                            title="Resume"
                          >
                            <Play className="h-3.5 w-3.5" />
                          </button>
                        )}
                        <button
                          onClick={() => cancelTransfer(task.id)}
                          className="p-1.5 rounded-lg bg-vault-800 hover:bg-red-500/20 text-slate-400 hover:text-red-400 transition-colors"
                          title="Cancel"
                        >
                          <X className="h-3.5 w-3.5" />
                        </button>
                      </div>
                    </div>

                    {/* Progress Bar */}
                    <div className="h-1.5 w-full rounded-full bg-vault-800 overflow-hidden">
                      <div
                        className={`h-full transition-all duration-300 ${
                          task.status === 'completed'
                            ? 'bg-emerald-500'
                            : task.status === 'error'
                            ? 'bg-red-500'
                            : task.status === 'paused'
                            ? 'bg-amber-500'
                            : 'bg-blue-500'
                        }`}
                        style={{ width: `${percent}%` }}
                      />
                    </div>

                    {task.retryStatus && task.status === 'running' && (
                      <p className="text-[11px] text-amber-400/90 leading-tight">{task.retryStatus}</p>
                    )}

                    {task.error && (
                      <p className="text-[11px] text-red-400/90 leading-tight">{task.error}</p>
                    )}
                  </div>
                );
              })}
            </div>
          )}
        </div>
      )}

      {/* Section 3: Downloads & Restores */}
      {(activeTabSection === 'all' || activeTabSection === 'downloads') && (
        <div className="rounded-2xl bg-vault-900 border border-vault-800 p-5 space-y-4">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-3">
              <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-purple-600/20 text-purple-400">
                <Download className="h-5 w-5" />
              </div>
              <div>
                <h3 className="font-semibold text-white text-sm">Downloads & Restores</h3>
                <p className="text-xs text-slate-400">Reassembled chunk downloads & device restore queue</p>
              </div>
            </div>
            <span className="text-xs text-slate-400 font-medium">
              {downloads.length} files
            </span>
          </div>

          {downloads.length === 0 ? (
            <div className="rounded-xl bg-vault-950/60 border border-dashed border-vault-850 p-6 text-center text-xs text-slate-500">
              No active downloads or restore operations
            </div>
          ) : (
            <div className="space-y-2.5">
              {downloads.map(task => {
                const percent = task.totalBytes > 0 ? Math.round((task.progressBytes / task.totalBytes) * 100) : 0;
                return (
                  <div
                    key={task.id}
                    className="rounded-xl bg-vault-950 border border-vault-850 p-3.5 space-y-2.5"
                  >
                    <div className="flex items-center justify-between text-xs">
                      <div className="min-w-0 pr-3">
                        <p className="font-mono text-slate-200 truncate">{task.fileName}</p>
                        <div className="flex items-center gap-2 text-[11px] text-slate-400 mt-0.5">
                          <span>{formatBytes(task.progressBytes)} / {formatBytes(task.totalBytes)}</span>
                          {task.speedBytesPerSec > 0 && (
                            <span className="text-purple-400 font-mono">
                              {formatBytes(task.speedBytesPerSec)}/s
                            </span>
                          )}
                        </div>
                      </div>

                      <div className="flex items-center gap-2 shrink-0">
                        {task.status === 'completed' && (
                          <span className="flex items-center gap-1 rounded bg-emerald-500/10 border border-emerald-500/20 px-2 py-0.5 text-xs text-emerald-400">
                            <CheckCircle className="h-3.5 w-3.5" /> Done
                          </span>
                        )}
                        {task.status === 'error' && (
                          <span className="flex items-center gap-1 rounded bg-red-500/10 border border-red-500/20 px-2 py-0.5 text-xs text-red-400">
                            <AlertCircle className="h-3.5 w-3.5" /> Error
                          </span>
                        )}
                        <button
                          onClick={() => cancelTransfer(task.id)}
                          className="p-1.5 rounded-lg bg-vault-800 hover:bg-red-500/20 text-slate-400 hover:text-red-400 transition-colors"
                          title="Cancel"
                        >
                          <X className="h-3.5 w-3.5" />
                        </button>
                      </div>
                    </div>

                    <div className="h-1.5 w-full rounded-full bg-vault-800 overflow-hidden">
                      <div
                        className={`h-full transition-all duration-300 ${
                          task.status === 'completed'
                            ? 'bg-emerald-500'
                            : task.status === 'error'
                            ? 'bg-red-500'
                            : 'bg-purple-500'
                        }`}
                        style={{ width: `${percent}%` }}
                      />
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      )}
    </div>
  );
};
