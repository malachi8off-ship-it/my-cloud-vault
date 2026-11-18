import React, { useState, useEffect } from 'react';
import {
  Download,
  Clock,
  Eye,
  Film,
  HardDrive,
  Calendar,
  AlertCircle,
  ShieldCheck,
  Layers
} from 'lucide-react';
import { ApiClient } from '../services/api';
import { DownloadWorkerPool } from '../services/downloader';

interface PublicShareViewProps {
  token: string;
}

function formatBytes(bytes: number, decimals = 2): string {
  if (bytes === 0) return '0 B';
  const k = 1024;
  const dm = decimals < 0 ? 0 : decimals;
  const sizes = ['B', 'KB', 'MB', 'GB', 'TB'];
  const i = Math.floor(Math.log(bytes) / Math.log(k));
  return parseFloat((bytes / Math.pow(k, i)).toFixed(dm)) + ' ' + sizes[i];
}

export const PublicShareView: React.FC<PublicShareViewProps> = ({ token }) => {
  const [data, setData] = useState<any>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  // Download state
  const [downloading, setDownloading] = useState(false);
  const [downloadProgress, setDownloadProgress] = useState(0);
  const [downloadSpeed, setDownloadSpeed] = useState(0);

  useEffect(() => {
    const fetchMetadata = async () => {
      setLoading(true);
      setError(null);
      try {
        const res = await fetch(ApiClient.getFullUrl(`/api/share/${token}/meta`));
        if (res.status === 410) {
          setError('This share link has expired.');
          return;
        }
        if (!res.ok) {
          setError('Share link not found or invalid.');
          return;
        }
        const json = await res.json() as any;
        setData(json);
      } catch (e: any) {
        setError(e.message || 'Failed to load shared media');
      } finally {
        setLoading(false);
      }
    };

    fetchMetadata();
  }, [token]);

  const handleDownload = async () => {
    if (!data?.media) return;
    setDownloading(true);
    setDownloadProgress(0);

    const pool = new DownloadWorkerPool(data.media, {
      concurrency: 3,
      isShareToken: token,
      onProgress: (p) => {
        setDownloadProgress(p.percentage);
        setDownloadSpeed(p.speedBytesPerSec);
      }
    });

    try {
      await pool.start();
    } catch (e: any) {
      alert(`Download error: ${e.message}`);
    } finally {
      setDownloading(false);
    }
  };

  if (loading) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-vault-950 text-slate-400 p-4">
        <div className="text-center">
          <div className="mx-auto mb-3 h-10 w-10 animate-spin rounded-full border-2 border-blue-500 border-t-transparent" />
          <p className="text-sm">Loading shared media...</p>
        </div>
      </div>
    );
  }

  if (error || !data?.media) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-vault-950 p-4">
        <div className="max-w-md w-full rounded-2xl bg-vault-900 border border-vault-800 p-8 text-center shadow-2xl">
          <div className="mx-auto mb-4 flex h-14 w-14 items-center justify-center rounded-2xl bg-red-500/10 text-red-400 border border-red-500/20">
            <AlertCircle className="h-7 w-7" />
          </div>
          <h2 className="text-xl font-bold text-white">Unavailable</h2>
          <p className="mt-2 text-sm text-slate-400">{error || 'This media link is not available.'}</p>
          <a
            href="/"
            className="mt-6 inline-block rounded-xl bg-vault-800 hover:bg-vault-700 px-4 py-2 text-xs font-semibold text-slate-200 transition-colors"
          >
            Go to CloudVault
          </a>
        </div>
      </div>
    );
  }

  const media = data.media;
  const isVideo = media.mime_type.toLowerCase().startsWith('video/');
  const firstChunkUrl = ApiClient.getFullUrl(`/api/share/${token}/chunk/0`);

  return (
    <div className="min-h-screen bg-vault-950 text-slate-100 flex flex-col justify-between">
      {/* Header */}
      <header className="border-b border-vault-850 bg-vault-900/50 backdrop-blur-md px-6 py-4 flex items-center justify-between">
        <div className="flex items-center gap-2">
          <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-blue-600/20 text-blue-500">
            <ShieldCheck className="h-5 w-5" />
          </div>
          <span className="font-bold tracking-tight text-white">CloudVault Shared Media</span>
        </div>

        <div className="flex items-center gap-4 text-xs text-slate-400">
          <span className="flex items-center gap-1">
            <Eye className="h-3.5 w-3.5" />
            <span>{data.views_count} views</span>
          </span>
          {data.expires_at && (
            <span className="flex items-center gap-1 text-amber-400">
              <Clock className="h-3.5 w-3.5" />
              <span>Expires {new Date(data.expires_at).toLocaleDateString()}</span>
            </span>
          )}
        </div>
      </header>

      {/* Main Content */}
      <main className="flex-1 flex flex-col items-center justify-center p-4 max-w-4xl mx-auto w-full my-6">
        <div className="w-full rounded-3xl bg-vault-900 border border-vault-800 overflow-hidden shadow-2xl">
          {/* Media Player / Image */}
          <div className="relative aspect-video max-h-[65vh] w-full bg-black flex items-center justify-center overflow-hidden">
            {isVideo ? (
              media.is_chunked === 0 ? (
                <video
                  src={firstChunkUrl}
                  controls
                  playsInline
                  className="h-full w-full object-contain"
                />
              ) : (
                <div className="flex flex-col items-center gap-3 p-6 text-center">
                  <Film className="h-14 w-14 text-blue-500 animate-pulse" />
                  <p className="text-xs text-slate-400">
                    High-Definition Multi-Part Video ({media.total_chunks} parts, {formatBytes(media.file_size)})
                  </p>
                  <button
                    onClick={handleDownload}
                    disabled={downloading}
                    className="rounded-xl bg-blue-600 hover:bg-blue-500 px-4 py-2 text-xs font-semibold text-white shadow-lg shadow-blue-600/25 transition-all"
                  >
                    Download & Play
                  </button>
                </div>
              )
            ) : (
              <img
                src={media.is_chunked === 0 ? firstChunkUrl : (media.thumbnail_base64 || firstChunkUrl)}
                alt={media.file_name}
                className="h-full w-full object-contain"
              />
            )}
          </div>

          {/* Details & Download bar */}
          <div className="p-6 space-y-4">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
              <div>
                <h1 className="text-lg font-bold text-white truncate max-w-lg">{media.file_name}</h1>
                <div className="flex items-center gap-3 text-xs text-slate-400 mt-1">
                  <span className="flex items-center gap-1">
                    <HardDrive className="h-3.5 w-3.5 text-blue-400" />
                    <span>{formatBytes(media.file_size)}</span>
                  </span>
                  <span className="flex items-center gap-1">
                    <Calendar className="h-3.5 w-3.5 text-emerald-400" />
                    <span>{new Date(media.taken_at).toLocaleDateString()}</span>
                  </span>
                  {media.is_chunked === 1 && (
                    <span className="flex items-center gap-1">
                      <Layers className="h-3.5 w-3.5 text-indigo-400" />
                      <span>{media.total_chunks} Chunks</span>
                    </span>
                  )}
                </div>
              </div>

              <button
                onClick={handleDownload}
                disabled={downloading}
                className="flex items-center justify-center gap-2 rounded-xl bg-blue-600 hover:bg-blue-500 active:scale-95 px-6 py-3 font-semibold text-white shadow-lg shadow-blue-600/25 transition-all disabled:opacity-50"
              >
                <Download className="h-4 w-4" />
                <span>{downloading ? `Downloading (${downloadProgress}%)` : 'Download File'}</span>
              </button>
            </div>

            {/* Download Progress */}
            {downloading && (
              <div className="space-y-1.5 pt-2">
                <div className="h-2 w-full rounded-full bg-vault-800 overflow-hidden">
                  <div
                    className="h-full bg-blue-500 transition-all duration-300"
                    style={{ width: `${downloadProgress}%` }}
                  />
                </div>
                <div className="flex items-center justify-between text-[11px] text-slate-400">
                  <span>Assembling 19 MB chunks with Zero-RAM stream...</span>
                  {downloadSpeed > 0 && <span>{formatBytes(downloadSpeed)}/s</span>}
                </div>
              </div>
            )}
          </div>
        </div>
      </main>

      {/* Footer */}
      <footer className="border-t border-vault-850 py-4 text-center text-xs text-slate-500">
        Powered by CloudVault • 100% Free Cloudflare D1 & Telegram Cloud Storage
      </footer>
    </div>
  );
};
