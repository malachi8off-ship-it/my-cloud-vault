import React, { useState } from 'react';
import {
  Database,
  Download,
  Upload,
  Send,
  ShieldCheck,
  CheckCircle2,
  AlertCircle,
  FileJson
} from 'lucide-react';
import { ApiClient } from '../services/api';

export const BackupSettings: React.FC = () => {
  const [exporting, setExporting] = useState(false);
  const [importing, setImporting] = useState(false);
  const [telegramExporting, setTelegramExporting] = useState(false);
  const [message, setMessage] = useState<{ text: string; isError?: boolean } | null>(null);

  const handleExportJson = async () => {
    setExporting(true);
    setMessage(null);
    try {
      const res = await ApiClient.fetchWithAuth('/api/backup/export');
      if (!res.ok) throw new Error('Failed to export database snapshot');

      const blob = await res.blob();
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `cloudvault_db_snapshot_${new Date().toISOString().slice(0, 10)}.json`;
      document.body.appendChild(a);
      a.click();
      setTimeout(() => {
        document.body.removeChild(a);
        URL.revokeObjectURL(url);
      }, 2000);

      setMessage({ text: 'Database JSON snapshot exported and downloaded successfully.' });
    } catch (e: any) {
      setMessage({ text: e.message || 'Export error', isError: true });
    } finally {
      setExporting(false);
    }
  };

  const handleImportJson = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;

    if (!confirm('Warning: Restoring from this JSON snapshot will merge records into your Cloudflare D1 database. Continue?')) {
      e.target.value = '';
      return;
    }

    setImporting(true);
    setMessage(null);

    try {
      const text = await file.text();
      const json = JSON.parse(text);

      const res = await ApiClient.fetchWithAuth('/api/backup/import', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(json)
      });

      const data = await res.json() as any;
      if (!res.ok) throw new Error(data.error || 'Restore failed');

      setMessage({
        text: `Restored successfully! (${data.restored.media} media items, ${data.restored.media_chunks} chunks)`
      });
      // Trigger media refresh
      window.dispatchEvent(new CustomEvent('vault-media-uploaded'));
    } catch (e: any) {
      setMessage({ text: e.message || 'Import error', isError: true });
    } finally {
      setImporting(false);
      e.target.value = '';
    }
  };

  const handleSendTelegramSnapshot = async () => {
    setTelegramExporting(true);
    setMessage(null);
    try {
      const res = await ApiClient.fetchWithAuth('/api/backup/telegram', { method: 'POST' });
      const data = await res.json() as any;
      if (!res.ok) throw new Error(data.error || 'Telegram backup failed');

      setMessage({
        text: `Snapshot #${data.message_id} successfully sent directly to private Telegram channel!`
      });
    } catch (e: any) {
      setMessage({ text: e.message || 'Failed to send snapshot to Telegram', isError: true });
    } finally {
      setTelegramExporting(false);
    }
  };

  return (
    <div className="rounded-2xl bg-vault-900 border border-vault-800 p-5 space-y-5">
      <div className="flex items-center gap-3">
        <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-indigo-600/20 text-indigo-400">
          <Database className="h-5 w-5" />
        </div>
        <div>
          <h3 className="font-semibold text-white text-sm">
            Disaster-Recovery & Database Backups
          </h3>
          <p className="text-xs text-slate-400">
            Export, restore, or archive your D1 database index to Telegram
          </p>
        </div>
      </div>

      {message && (
        <div
          className={`rounded-xl p-3 text-xs flex items-center gap-2 ${
            message.isError
              ? 'bg-red-500/10 border border-red-500/20 text-red-400'
              : 'bg-emerald-500/10 border border-emerald-500/20 text-emerald-400'
          }`}
        >
          {message.isError ? <AlertCircle className="h-4 w-4 shrink-0" /> : <CheckCircle2 className="h-4 w-4 shrink-0" />}
          <span>{message.text}</span>
        </div>
      )}

      <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
        {/* Export JSON */}
        <div className="rounded-xl bg-vault-950 border border-vault-850 p-4 flex flex-col justify-between">
          <div className="space-y-1 mb-4">
            <div className="flex items-center gap-2 text-blue-400 text-xs font-semibold">
              <Download className="h-4 w-4" />
              <span>Export JSON Backup</span>
            </div>
            <p className="text-[11px] text-slate-400">
              Download complete local JSON snapshot of all albums, media, chunks, and share links.
            </p>
          </div>
          <button
            onClick={handleExportJson}
            disabled={exporting}
            className="w-full rounded-xl bg-vault-850 hover:bg-vault-800 border border-vault-700 py-2 text-xs font-semibold text-slate-200 transition-colors"
          >
            {exporting ? 'Generating...' : 'Download JSON'}
          </button>
        </div>

        {/* Import JSON */}
        <div className="rounded-xl bg-vault-950 border border-vault-850 p-4 flex flex-col justify-between">
          <div className="space-y-1 mb-4">
            <div className="flex items-center gap-2 text-emerald-400 text-xs font-semibold">
              <Upload className="h-4 w-4" />
              <span>Restore from JSON</span>
            </div>
            <p className="text-[11px] text-slate-400">
              Rebuild or restore D1 SQLite tables from an exported JSON backup file.
            </p>
          </div>
          <label className="w-full text-center cursor-pointer rounded-xl bg-vault-850 hover:bg-vault-800 border border-vault-700 py-2 text-xs font-semibold text-slate-200 transition-colors block">
            {importing ? 'Restoring...' : 'Select JSON File'}
            <input
              type="file"
              accept=".json,application/json"
              onChange={handleImportJson}
              disabled={importing}
              className="hidden"
            />
          </label>
        </div>

        {/* Telegram Direct Snapshot */}
        <div className="rounded-xl bg-vault-950 border border-vault-850 p-4 flex flex-col justify-between">
          <div className="space-y-1 mb-4">
            <div className="flex items-center gap-2 text-indigo-400 text-xs font-semibold">
              <Send className="h-4 w-4" />
              <span>Telegram Snapshot</span>
            </div>
            <p className="text-[11px] text-slate-400">
              Push a full `#DB_BACKUP_YYYY_MM_DD` JSON index directly into the private Telegram channel.
            </p>
          </div>
          <button
            onClick={handleSendTelegramSnapshot}
            disabled={telegramExporting}
            className="w-full rounded-xl bg-indigo-600 hover:bg-indigo-500 py-2 text-xs font-semibold text-white shadow-lg shadow-indigo-600/20 transition-colors"
          >
            {telegramExporting ? 'Sending to Telegram...' : 'Send to Channel'}
          </button>
        </div>
      </div>
    </div>
  );
};
