import React, { useState, useEffect, useCallback } from 'react';
import {
  Download,
  Clock,
  Eye,
  Film,
  HardDrive,
  Calendar,
  AlertCircle,
  ShieldCheck,
  Layers,
  Folder,
  FileText,
  ChevronRight,
  X,
  Image as ImageIcon
} from 'lucide-react';
import { ApiClient } from '../services/api';
import { DownloadWorkerPool } from '../services/downloader';

interface PublicShareViewProps {
  token: string;
}

function formatBytes(bytes: number, decimals = 2): string {
  if (!bytes || bytes === 0) return '0 B';
  const k = 1024;
  const dm = decimals < 0 ? 0 : decimals;
  const sizes = ['B', 'KB', 'MB', 'GB', 'TB'];
  const i = Math.floor(Math.log(bytes) / Math.log(k));
  return parseFloat((bytes / Math.pow(k, i)).toFixed(dm)) + ' ' + sizes[i];
}

function isTextFile(fileName: string, mimeType: string): boolean {
  const m = (mimeType || '').toLowerCase();
  if (m.startsWith('text/') || m === 'application/json' || m === 'application/xml') return true;
  const ext = fileName.split('.').pop()?.toLowerCase() || '';
  return ['txt', 'md', 'json', 'csv', 'log', 'js', 'ts', 'tsx', 'jsx', 'py', 'html', 'css', 'xml', 'yml', 'yaml'].includes(ext);
}

export const PublicShareView: React.FC<PublicShareViewProps> = ({ token }) => {
  const [data, setData] = useState<any>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [activeFolderId, setActiveFolderId] = useState<string | null>(null);
  const [previewItem, setPreviewItem] = useState<any | null>(null);
  const [previewText, setPreviewText] = useState<string | null>(null);

  // Download state
  const [downloading, setDownloading] = useState(false);
  const [downloadProgress, setDownloadProgress] = useState(0);
  const [downloadSpeed, setDownloadSpeed] = useState(0);

  const fetchShare = useCallback(async (folderId?: string | null) => {
    setLoading(true);
    setError(null);
    try {
      const qs = folderId ? `?folder_id=${encodeURIComponent(folderId)}` : '';
      const res = await fetch(ApiClient.getFullUrl(`/api/shares/${token}${qs}`));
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
      setError(e.message || 'Failed to load shared content');
    } finally {
      setLoading(false);
    }
  }, [token]);

  useEffect(() => {
    fetchShare(activeFolderId);
  }, [fetchShare, activeFolderId]);

  useEffect(() => {
    if (!previewItem) {
      setPreviewText(null);
      return;
    }
    if (isTextFile(previewItem.file_name, previewItem.mime_type)) {
      const url = ApiClient.getFullUrl(`/api/shares/${token}/stream/${previewItem.id}`);
      fetch(url)
        .then(r => r.text())
        .then(txt => setPreviewText(txt.slice(0, 200000)))
        .catch(() => setPreviewText('Failed to load text preview.'));
    } else {
      setPreviewText(null);
    }
  }, [previewItem, token]);

  const handleDownloadFile = async (fileItem: any) => {
    if (!fileItem) return;
    if (fileItem.is_chunked === 0) {
      const url = ApiClient.getFullUrl(`/api/shares/${token}/stream/${fileItem.id}`);
      const a = document.createElement('a');
      a.href = url;
      a.download = fileItem.file_name;
      document.body.appendChild(a);
      a.click();
      setTimeout(() => document.body.removeChild(a), 1000);
      return;
    }

    setDownloading(true);
    setDownloadProgress(0);
    const pool = new DownloadWorkerPool(fileItem, {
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
          <p className="text-sm">Loading shared content...</p>
        </div>
      </div>
    );
  }

  if (error || (!data?.media && data?.type !== 'folder' && data?.type !== 'collection')) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-vault-950 p-4">
        <div className="max-w-md w-full rounded-2xl bg-vault-900 border border-vault-800 p-8 text-center shadow-2xl">
          <div className="mx-auto mb-4 flex h-14 w-14 items-center justify-center rounded-2xl bg-red-500/10 text-red-400 border border-red-500/20">
            <AlertCircle className="h-7 w-7" />
          </div>
          <h2 className="text-xl font-bold text-white">Unavailable</h2>
          <p className="mt-2 text-sm text-slate-400">{error || 'This share link is not available.'}</p>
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

  // Multi-item Collection Share View
  if (data.type === 'collection') {
    const files = Array.isArray(data.files) ? data.files : [];
    const totalBytes = files.reduce((acc: number, f: any) => acc + (Number(f.file_size) || 0), 0);

    const handleDownloadAll = async () => {
      if (downloading || files.length === 0) return;
      setDownloading(true);
      try {
        for (let i = 0; i < files.length; i++) {
          const fileItem = files[i];
          setDownloadProgress(Math.round(((i + 1) / files.length) * 100));
          await handleDownloadFile(fileItem);
          await new Promise(r => setTimeout(r, 400));
        }
      } finally {
        setDownloading(false);
      }
    };

    return (
      <div className="min-h-screen bg-vault-950 text-slate-100 flex flex-col justify-between">
        <header className="border-b border-vault-850 bg-vault-900/50 backdrop-blur-md px-6 py-4 flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2.5">
            <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-blue-600/20 text-blue-500">
              <Layers className="h-5 w-5" />
            </div>
            <div>
              <span className="font-bold tracking-tight text-white block leading-tight">
                {data.title || `${files.length} Shared Items`}
              </span>
              <span className="text-[11px] text-slate-400">
                {files.length} files • {formatBytes(totalBytes)}
              </span>
            </div>
          </div>

          <div className="flex items-center gap-3 text-xs text-slate-400">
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
            <button
              onClick={handleDownloadAll}
              disabled={downloading || files.length === 0}
              className="flex items-center gap-1.5 rounded-xl bg-blue-600 hover:bg-blue-500 disabled:opacity-50 px-3.5 py-2 text-xs font-semibold text-white transition-colors"
            >
              <Download className="h-3.5 w-3.5" />
              <span>{downloading ? `Downloading (${downloadProgress}%)` : `Download All (${files.length})`}</span>
            </button>
          </div>
        </header>

        <main className="flex-1 max-w-6xl mx-auto w-full p-4 sm:p-6">
          <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5 gap-3">
            {files.map((file: any) => {
              const mime = (file.mime_type || '').toLowerCase();
              const isVid = mime.startsWith('video/');
              const isImg = mime.startsWith('image/');
              const thumbUrl = file.has_thumbnail
                ? ApiClient.getFullUrl(`/api/shares/${token}/stream/${file.id}?thumb=1`)
                : null;

              return (
                <div
                  key={file.id}
                  className="group relative rounded-xl bg-vault-900 border border-vault-800 overflow-hidden flex flex-col"
                >
                  <button
                    onClick={() => setPreviewItem(file)}
                    className="relative aspect-square w-full bg-vault-950 overflow-hidden flex items-center justify-center"
                  >
                    {thumbUrl ? (
                      <img
                        src={thumbUrl}
                        alt={file.file_name}
                        loading="lazy"
                        decoding="async"
                        className="h-full w-full object-cover group-hover:scale-105 transition-transform duration-200"
                      />
                    ) : (
                      <div className="flex flex-col items-center gap-1 text-slate-500">
                        {isVid ? <Film className="h-8 w-8 text-blue-400" /> : isImg ? <ImageIcon className="h-8 w-8" /> : <FileText className="h-8 w-8" />}
                      </div>
                    )}
                    {isVid && (
                      <span className="absolute top-2 right-2 rounded-md bg-black/70 px-1.5 py-0.5 text-[10px] font-medium text-white flex items-center gap-1">
                        <Film className="h-3 w-3 text-blue-400" /> Video
                      </span>
                    )}
                  </button>

                  <div className="p-2.5 flex items-center justify-between gap-2 bg-vault-900">
                    <div className="min-w-0">
                      <p className="text-xs font-medium text-slate-100 truncate">{file.file_name}</p>
                      <p className="text-[10px] text-slate-400">{formatBytes(file.file_size)}</p>
                    </div>
                    <button
                      onClick={() => handleDownloadFile(file)}
                      className="p-1.5 rounded-lg bg-vault-800 hover:bg-blue-600 text-slate-300 hover:text-white transition-colors shrink-0"
                      title="Download"
                    >
                      <Download className="h-3.5 w-3.5" />
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        </main>

        {previewItem && (
          <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/90 backdrop-blur-md p-4">
            <div className="relative w-full max-w-4xl rounded-2xl bg-vault-900 border border-vault-800 overflow-hidden shadow-2xl">
              <div className="flex items-center justify-between px-4 py-3 border-b border-vault-850">
                <h3 className="text-sm font-semibold text-white truncate pr-4">{previewItem.file_name}</h3>
                <div className="flex items-center gap-2">
                  <button
                    onClick={() => handleDownloadFile(previewItem)}
                    className="flex items-center gap-1.5 rounded-lg bg-blue-600 hover:bg-blue-500 px-3 py-1.5 text-xs font-semibold text-white"
                  >
                    <Download className="h-3.5 w-3.5" />
                    <span>Download</span>
                  </button>
                  <button
                    onClick={() => setPreviewItem(null)}
                    className="p-1.5 rounded-lg bg-vault-800 text-slate-300 hover:text-white"
                  >
                    <X className="h-4 w-4" />
                  </button>
                </div>
              </div>

              <div className="p-4 bg-black/60 flex items-center justify-center min-h-[300px] max-h-[75vh] overflow-auto">
                {previewItem.mime_type?.toLowerCase().startsWith('video/') ? (
                  <video
                    src={ApiClient.getFullUrl(`/api/shares/${token}/stream/${previewItem.id}`)}
                    controls
                    autoPlay
                    playsInline
                    preload="metadata"
                    className="max-h-[68vh] w-full object-contain rounded-lg"
                  />
                ) : previewItem.mime_type?.toLowerCase().startsWith('image/') ? (
                  <img
                    src={ApiClient.getFullUrl(`/api/shares/${token}/stream/${previewItem.id}`)}
                    alt={previewItem.file_name}
                    className="max-h-[68vh] object-contain rounded-lg"
                  />
                ) : (previewItem.mime_type?.toLowerCase() === 'application/pdf' || previewItem.file_name.toLowerCase().endsWith('.pdf')) ? (
                  <iframe
                    src={ApiClient.getFullUrl(`/api/shares/${token}/stream/${previewItem.id}`)}
                    className="w-full h-[68vh] rounded-lg bg-white"
                    title={previewItem.file_name}
                  />
                ) : previewText !== null ? (
                  <pre className="w-full max-h-[68vh] overflow-auto rounded-lg bg-vault-950 p-4 text-xs font-mono text-slate-200 whitespace-pre-wrap">
                    {previewText}
                  </pre>
                ) : (
                  <div className="text-center text-slate-400 space-y-2 py-12">
                    <FileText className="h-12 w-12 mx-auto text-slate-500" />
                    <p className="text-sm">Preview not available for this file type.</p>
                  </div>
                )}
              </div>
            </div>
          </div>
        )}

        <footer className="py-4 text-center text-[11px] text-slate-600">
          Powered by CloudVault • Unlimited Telegram-Backed Cloud
        </footer>
      </div>
    );
  }

  // Folder Share View
  if (data.type === 'folder') {
    const folders = Array.isArray(data.folders) ? data.folders : [];
    const files = Array.isArray(data.files) ? data.files : [];
    const breadcrumbs = Array.isArray(data.breadcrumbs) ? data.breadcrumbs : [];

    return (
      <div className="min-h-screen bg-vault-950 text-slate-100 flex flex-col justify-between">
        <header className="border-b border-vault-850 bg-vault-900/50 backdrop-blur-md px-6 py-4 flex items-center justify-between">
          <div className="flex items-center gap-2">
            <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-blue-600/20 text-blue-500">
              <ShieldCheck className="h-5 w-5" />
            </div>
            <span className="font-bold tracking-tight text-white">CloudVault Shared Folder</span>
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

        <main className="flex-1 max-w-5xl mx-auto w-full p-4 sm:p-6 space-y-5">
          {/* Breadcrumbs */}
          <div className="flex flex-wrap items-center gap-1.5 text-sm bg-vault-900/70 border border-vault-800 rounded-xl px-4 py-2.5">
            {breadcrumbs.map((bc: any, idx: number) => (
              <React.Fragment key={bc.id}>
                {idx > 0 && <ChevronRight className="h-4 w-4 text-slate-600" />}
                <button
                  onClick={() => setActiveFolderId(bc.id)}
                  className={`font-medium transition-colors ${
                    idx === breadcrumbs.length - 1 ? 'text-white' : 'text-blue-400 hover:text-blue-300'
                  }`}
                >
                  {bc.name}
                </button>
              </React.Fragment>
            ))}
          </div>

          {/* Folder & File List */}
          <div className="rounded-2xl bg-vault-900 border border-vault-800 divide-y divide-vault-850 overflow-hidden">
            {folders.length === 0 && files.length === 0 && (
              <div className="py-16 text-center text-sm text-slate-500">
                This folder is empty.
              </div>
            )}

            {folders.map((f: any) => (
              <button
                key={f.id}
                onClick={() => setActiveFolderId(f.id)}
                className="w-full flex items-center justify-between px-4 py-3 hover:bg-vault-850/70 transition-colors text-left"
              >
                <div className="flex items-center gap-3 min-w-0">
                  <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-amber-500/15 text-amber-400 shrink-0">
                    <Folder className="h-5 w-5" />
                  </div>
                  <span className="text-sm font-medium text-white truncate">{f.name}</span>
                </div>
                <ChevronRight className="h-4 w-4 text-slate-500 shrink-0" />
              </button>
            ))}

            {files.map((file: any) => {
              const mime = (file.mime_type || '').toLowerCase();
              const isImg = mime.startsWith('image/');
              const isVid = mime.startsWith('video/');
              return (
                <div
                  key={file.id}
                  className="flex items-center justify-between px-4 py-3 hover:bg-vault-850/50 transition-colors gap-3"
                >
                  <button
                    onClick={() => setPreviewItem(file)}
                    className="flex items-center gap-3 min-w-0 flex-1 text-left"
                  >
                    {file.thumbnail_base64 ? (
                      <img
                        src={file.thumbnail_base64}
                        alt={file.file_name}
                        className="h-10 w-10 rounded-lg object-cover bg-vault-950 shrink-0"
                      />
                    ) : (
                      <div className="flex h-10 w-10 items-center justify-center rounded-lg bg-blue-500/10 text-blue-400 shrink-0">
                        {isVid ? <Film className="h-5 w-5" /> : isImg ? <ImageIcon className="h-5 w-5" /> : <FileText className="h-5 w-5" />}
                      </div>
                    )}
                    <div className="min-w-0">
                      <p className="text-sm font-medium text-slate-100 truncate">{file.file_name}</p>
                      <p className="text-xs text-slate-400">{formatBytes(file.file_size)}</p>
                    </div>
                  </button>

                  <div className="flex items-center gap-2 shrink-0">
                    <button
                      onClick={() => setPreviewItem(file)}
                      className="rounded-lg bg-vault-800 hover:bg-vault-700 px-3 py-1.5 text-xs font-medium text-slate-200 transition-colors"
                    >
                      Preview
                    </button>
                    <button
                      onClick={() => handleDownloadFile(file)}
                      className="flex items-center gap-1 rounded-lg bg-blue-600 hover:bg-blue-500 px-3 py-1.5 text-xs font-semibold text-white transition-colors"
                    >
                      <Download className="h-3.5 w-3.5" />
                      <span className="hidden sm:inline">Download</span>
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        </main>

        {/* Preview Modal inside Shared Folder */}
        {previewItem && (
          <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/90 backdrop-blur-md p-4">
            <div className="relative w-full max-w-4xl rounded-2xl bg-vault-900 border border-vault-800 overflow-hidden shadow-2xl">
              <div className="flex items-center justify-between px-4 py-3 border-b border-vault-850">
                <h3 className="text-sm font-semibold text-white truncate pr-4">{previewItem.file_name}</h3>
                <div className="flex items-center gap-2">
                  <button
                    onClick={() => handleDownloadFile(previewItem)}
                    className="flex items-center gap-1.5 rounded-lg bg-blue-600 hover:bg-blue-500 px-3 py-1.5 text-xs font-semibold text-white"
                  >
                    <Download className="h-3.5 w-3.5" />
                    <span>Download</span>
                  </button>
                  <button
                    onClick={() => setPreviewItem(null)}
                    className="p-1.5 rounded-lg bg-vault-800 text-slate-300 hover:text-white"
                  >
                    <X className="h-4 w-4" />
                  </button>
                </div>
              </div>

              <div className="p-4 bg-black/60 flex items-center justify-center min-h-[300px] max-h-[75vh] overflow-auto">
                {previewItem.mime_type?.toLowerCase().startsWith('video/') ? (
                  <video
                    src={ApiClient.getFullUrl(`/api/shares/${token}/stream/${previewItem.id}`)}
                    controls
                    autoPlay
                    playsInline
                    preload="metadata"
                    className="max-h-[68vh] w-full object-contain rounded-lg"
                  />
                ) : previewItem.mime_type?.toLowerCase().startsWith('image/') ? (
                  <img
                    src={ApiClient.getFullUrl(`/api/shares/${token}/stream/${previewItem.id}`)}
                    alt={previewItem.file_name}
                    className="max-h-[68vh] object-contain rounded-lg"
                  />
                ) : (previewItem.mime_type?.toLowerCase() === 'application/pdf' || previewItem.file_name.toLowerCase().endsWith('.pdf')) ? (
                  <iframe
                    src={ApiClient.getFullUrl(`/api/shares/${token}/stream/${previewItem.id}`)}
                    className="w-full h-[68vh] rounded-lg bg-white"
                    title={previewItem.file_name}
                  />
                ) : previewText !== null ? (
                  <pre className="w-full max-h-[68vh] overflow-auto rounded-lg bg-vault-950 p-4 text-xs font-mono text-slate-200 whitespace-pre-wrap">
                    {previewText}
                  </pre>
                ) : (
                  <div className="text-center py-10 space-y-3">
                    <FileText className="h-12 w-12 text-slate-400 mx-auto" />
                    <p className="text-sm text-slate-300">{previewItem.file_name} ({formatBytes(previewItem.file_size)})</p>
                    <button
                      onClick={() => handleDownloadFile(previewItem)}
                      className="rounded-xl bg-blue-600 hover:bg-blue-500 px-5 py-2 text-xs font-semibold text-white"
                    >
                      Download File
                    </button>
                  </div>
                )}
              </div>
            </div>
          </div>
        )}

        <footer className="border-t border-vault-850 py-4 text-center text-xs text-slate-500">
          Powered by CloudVault • 100% Free Cloudflare D1 & Telegram Cloud Storage
        </footer>
      </div>
    );
  }

  // Single-File Share View
  const media = data.media;
  const isVideo = media.mime_type.toLowerCase().startsWith('video/');
  const streamUrl = ApiClient.getFullUrl(`/api/shares/${token}/stream/${media.id}`);

  return (
    <div className="min-h-screen bg-vault-950 text-slate-100 flex flex-col justify-between">
      <header className="border-b border-vault-850 bg-vault-900/50 backdrop-blur-md px-6 py-4 flex items-center justify-between">
        <div className="flex items-center gap-2">
          <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-blue-600/20 text-blue-500">
            <ShieldCheck className="h-5 w-5" />
          </div>
          <span className="font-bold tracking-tight text-white">CloudVault Shared File</span>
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

      <main className="flex-1 flex flex-col items-center justify-center p-4 max-w-4xl mx-auto w-full my-6">
        <div className="w-full rounded-3xl bg-vault-900 border border-vault-800 overflow-hidden shadow-2xl">
          <div className="relative aspect-video max-h-[65vh] w-full bg-black flex items-center justify-center overflow-hidden">
            {isVideo ? (
              <video
                src={streamUrl}
                controls
                playsInline
                preload="metadata"
                className="h-full w-full object-contain"
              />
            ) : media.mime_type.toLowerCase().startsWith('image/') ? (
              <img
                src={streamUrl}
                alt={media.file_name}
                className="h-full w-full object-contain"
              />
            ) : (media.mime_type.toLowerCase() === 'application/pdf' || media.file_name.toLowerCase().endsWith('.pdf')) ? (
              <iframe src={streamUrl} className="w-full h-full bg-white" title={media.file_name} />
            ) : (
              <div className="flex flex-col items-center gap-3 p-6 text-center">
                <FileText className="h-14 w-14 text-blue-500" />
                <p className="text-xs text-slate-400">{media.file_name} ({formatBytes(media.file_size)})</p>
              </div>
            )}
          </div>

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
                onClick={() => handleDownloadFile(media)}
                disabled={downloading}
                className="flex items-center justify-center gap-2 rounded-xl bg-blue-600 hover:bg-blue-500 active:scale-95 px-6 py-3 font-semibold text-white shadow-lg shadow-blue-600/25 transition-all disabled:opacity-50"
              >
                <Download className="h-4 w-4" />
                <span>{downloading ? `Downloading (${downloadProgress}%)` : 'Download File'}</span>
              </button>
            </div>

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

      <footer className="border-t border-vault-850 py-4 text-center text-xs text-slate-500">
        Powered by CloudVault • 100% Free Cloudflare D1 & Telegram Cloud Storage
      </footer>
    </div>
  );
};
