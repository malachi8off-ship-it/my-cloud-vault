import React, { useState } from 'react';
import {
  X,
  Play,
  Pause,
  Trash2,
  UploadCloud,
  DownloadCloud,
  CheckCircle2,
  AlertCircle,
  Activity,
  Layers
} from 'lucide-react';
import { useTransfer } from '../hooks/useTransfer';
import { TransferTask } from '../types';

function formatBytes(bytes: number, decimals = 1): string {
  if (bytes === 0) return '0 B';
  const k = 1024;
  const dm = decimals < 0 ? 0 : decimals;
  const sizes = ['B', 'KB', 'MB', 'GB', 'TB'];
  const i = Math.floor(Math.log(bytes) / Math.log(k));
  return parseFloat((bytes / Math.pow(k, i)).toFixed(dm)) + ' ' + sizes[i];
}

export const TransferDrawer: React.FC = () => {
  const {
    transfers,
    isDrawerOpen,
    setIsDrawerOpen,
    concurrency,
    setConcurrency,
    pauseTransfer,
    resumeTransfer,
    cancelTransfer,
    cancelAllManualUploads,
    clearCompleted,
    aggregateSpeed,
    totalActiveCount
  } = useTransfer();

  const [confirmClearAll, setConfirmClearAll] = useState(false);

  if (!isDrawerOpen) return null;

  const hasManualUploads = transfers.some(t => t.type === 'upload');

  return (
    <div className="fixed inset-0 z-50 flex justify-end bg-black/60 backdrop-blur-sm">
      <div className="relative flex h-full w-full max-w-md flex-col bg-vault-950 border-l border-vault-800 shadow-2xl safe-area-pb">
        {/* Drawer Header */}
        <div className="flex items-center justify-between border-b border-vault-850 p-4">
          <div className="flex items-center gap-2">
            <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-blue-600/20 text-blue-500">
              <Activity className="h-5 w-5" />
            </div>
            <div>
              <h3 className="font-semibold text-white text-sm">Transfers Manager</h3>
              <p className="text-[11px] text-slate-400">
                {totalActiveCount > 0 ? (
                  <span className="text-blue-400">
                    {totalActiveCount} active • {formatBytes(aggregateSpeed)}/s
                  </span>
                ) : (
                  'All transfers idle'
                )}
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2">
            {transfers.some(t => t.status === 'completed') && (
              <button
                onClick={clearCompleted}
                className="text-[11px] text-slate-400 hover:text-slate-200 px-2 py-1 rounded bg-vault-900 border border-vault-800"
              >
                Clear Done
              </button>
            )}
            {hasManualUploads && (
              confirmClearAll ? (
                <button
                  onClick={async () => {
                    await cancelAllManualUploads();
                    setConfirmClearAll(false);
                  }}
                  className="text-[11px] font-semibold text-white px-2 py-1 rounded bg-red-600 hover:bg-red-500"
                >
                  Confirm Clear?
                </button>
              ) : (
                <button
                  onClick={() => setConfirmClearAll(true)}
                  className="text-[11px] font-semibold text-red-400 hover:text-red-300 px-2 py-1 rounded bg-red-500/10 border border-red-500/30"
                >
                  Cancel All
                </button>
              )
            )}
            <button
              onClick={() => setIsDrawerOpen(false)}
              className="flex h-8 w-8 items-center justify-center rounded-lg bg-vault-900 text-slate-400 hover:text-white"
            >
              <X className="h-4 w-4" />
            </button>
          </div>
        </div>

        {/* Worker Pool Concurrency Selector */}
        <div className="flex items-center justify-between px-4 py-2.5 bg-vault-900/60 border-b border-vault-850 text-xs">
          <div className="flex items-center gap-1.5 text-slate-400">
            <Layers className="h-3.5 w-3.5 text-blue-400" />
            <span>Parallel Workers:</span>
          </div>
          <div className="flex items-center gap-1">
            {[1, 2, 3, 4].map(num => (
              <button
                key={num}
                onClick={() => setConcurrency(num)}
                className={`h-6 w-6 rounded text-xs font-semibold transition-colors ${
                  concurrency === num
                    ? 'bg-blue-600 text-white'
                    : 'bg-vault-850 text-slate-400 hover:text-slate-200'
                }`}
              >
                {num}
              </button>
            ))}
          </div>
        </div>

        {/* Transfers List */}
        <div className="flex-1 overflow-y-auto p-4 space-y-3">
          {transfers.length === 0 ? (
            <div className="py-20 text-center text-slate-500">
              <UploadCloud className="mx-auto mb-2 h-10 w-10 stroke-1" />
              <p className="text-xs">No active or recent transfers</p>
            </div>
          ) : (
            transfers.map(task => (
              <TransferItemCard
                key={task.id}
                task={task}
                onPause={() => pauseTransfer(task.id)}
                onResume={() => resumeTransfer(task.id)}
                onCancel={() => cancelTransfer(task.id)}
              />
            ))
          )}
        </div>
      </div>
    </div>
  );
};

interface TransferItemCardProps {
  task: TransferTask;
  onPause: () => void;
  onResume: () => void;
  onCancel: () => void;
}

const TransferItemCard: React.FC<TransferItemCardProps> = ({ task, onPause, onResume, onCancel }) => {
  const percent = Math.min(100, Math.round((task.progressBytes / (task.totalBytes || 1)) * 100));
  const isUpload = task.type === 'upload';

  return (
    <div className="rounded-xl bg-vault-900 border border-vault-800 p-3 space-y-2">
      <div className="flex items-center justify-between gap-2">
        <div className="flex items-center gap-2 min-w-0">
          <div
            className={`flex h-7 w-7 shrink-0 items-center justify-center rounded-lg ${
              isUpload ? 'bg-blue-600/20 text-blue-400' : 'bg-emerald-600/20 text-emerald-400'
            }`}
          >
            {isUpload ? <UploadCloud className="h-4 w-4" /> : <DownloadCloud className="h-4 w-4" />}
          </div>
          <div className="min-w-0">
            <h4 className="text-xs font-medium text-slate-200 truncate">{task.fileName}</h4>
            <div className="flex items-center gap-2 text-[10px] text-slate-400">
              <span>{formatBytes(task.fileSize)}</span>
              {task.totalChunks > 1 && <span>• {task.totalChunks} chunks</span>}
            </div>
          </div>
        </div>

        <div className="flex items-center gap-1 shrink-0">
          {task.status === 'running' && (
            <button
              onClick={onPause}
              className="p-1 rounded bg-vault-850 hover:bg-vault-800 text-slate-300"
              title="Pause"
            >
              <Pause className="h-3.5 w-3.5" />
            </button>
          )}

          {task.status === 'paused' && (
            <button
              onClick={onResume}
              className="p-1 rounded bg-blue-600/20 hover:bg-blue-600/30 text-blue-400"
              title="Resume"
            >
              <Play className="h-3.5 w-3.5" />
            </button>
          )}

          <button
            onClick={onCancel}
            className="p-1 rounded bg-vault-850 hover:bg-red-500/20 text-slate-400 hover:text-red-400"
            title="Cancel"
          >
            <Trash2 className="h-3.5 w-3.5" />
          </button>
        </div>
      </div>

      {/* Progress Bar */}
      <div className="space-y-1">
        <div className="h-1.5 w-full bg-vault-800 rounded-full overflow-hidden">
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

        <div className="flex items-center justify-between text-[10px] text-slate-400">
          <span>
            {task.status === 'completed' ? (
              <span className="text-emerald-400 flex items-center gap-1">
                <CheckCircle2 className="h-3 w-3" /> Completed
              </span>
            ) : task.status === 'error' ? (
              <span className="text-red-400 flex items-center gap-1">
                <AlertCircle className="h-3 w-3" /> {task.error || 'Failed'}
              </span>
            ) : task.status === 'paused' ? (
              <span className="text-amber-400 flex items-center gap-1">
                <Pause className="h-3 w-3" /> Paused
              </span>
            ) : task.retryStatus ? (
              <span className="text-amber-400">{task.retryStatus}</span>
            ) : (
              <span>
                {formatBytes(task.progressBytes)} / {formatBytes(task.totalBytes)} ({percent}%)
              </span>
            )}
          </span>

          {task.status === 'running' && task.speedBytesPerSec > 0 && (
            <span className="text-blue-400 font-mono">{formatBytes(task.speedBytesPerSec)}/s</span>
          )}
        </div>
      </div>
    </div>
  );
};
