import React, { useState, useEffect, useRef, useCallback } from 'react';
import { useAuth } from './hooks/useAuth';
import { TransferProvider, useTransfer } from './hooks/useTransfer';
import { ApiClient } from './services/api';
import { MediaItem, Album, UserProfile } from './types';
import { ProfileService } from './services/profile';

import { Navigation, TabType } from './components/Navigation';
import { TimelineGrid } from './components/TimelineGrid';
import { Lightbox } from './components/Lightbox';
import { TransferDrawer } from './components/TransferDrawer';
import { ShareModal } from './components/ShareModal';
import { AlbumGrid } from './components/AlbumGrid';
import { AlbumDetail } from './components/AlbumDetail';
import { AutoSyncSettings } from './components/AutoSyncSettings';
import { BackupSettings } from './components/BackupSettings';
import { StorageStatsBar } from './components/StorageStatsBar';
import { AuthModal } from './components/AuthModal';
import { PublicShareView } from './components/PublicShareView';
import { ProfilePickerModal } from './components/ProfilePickerModal';
import { PhoneRestoreWizard } from './components/PhoneRestoreWizard';
import { TransfersTab } from './components/TransfersTab';
import { DriveExplorer } from './components/DriveExplorer';
import { TrashView } from './components/TrashView';
import { ErrorBoundary } from './components/ErrorBoundary';

import { LogOut, Sliders, Shield, Trash2, RotateCcw, X, Cpu, RefreshCw, CheckCircle2, AlertCircle } from 'lucide-react';

function VaultApp() {
  const { isAuthenticated, loading: authLoading, login, logout } = useAuth();
  const {
    queueUploads,
    queueBatchDownloads,
    concurrency,
    setConcurrency,
    uploadEngine,
    setUploadEngine,
    localHelperConnected,
    refreshLocalHelperStatus
  } = useTransfer();

  // Navigation & Views
  const [currentTab, setCurrentTab] = useState<TabType>('photos');
  const [selectedAlbum, setSelectedAlbum] = useState<Album | null>(null);

  // Profile Management
  const [activeProfile, setActiveProfile] = useState<UserProfile>(() => ProfileService.getActiveProfile());
  const [profiles, setProfiles] = useState<UserProfile[]>(() => ProfileService.getProfiles());
  const [showProfilePicker, setShowProfilePicker] = useState<boolean>(() => {
    // Show on initial session if not explicitly picked yet in this session
    return !sessionStorage.getItem('cloudvault_profile_picked');
  });

  // Media Data
  const [media, setMedia] = useState<MediaItem[]>([]);
  const [albums, setAlbums] = useState<Album[]>([]);
  const [loadingMedia, setLoadingMedia] = useState(false);
  const [loadingAlbums, setLoadingAlbums] = useState(false);
  const [hasMoreMedia, setHasMoreMedia] = useState(false);
  const [loadingMoreMedia, setLoadingMoreMedia] = useState(false);

  // Search & Filter State
  const [searchQuery, setSearchQuery] = useState('');
  const [mediaTypeFilter, setMediaTypeFilter] = useState<'all' | 'image' | 'video'>('all');
  const [uploaderFilter, setUploaderFilter] = useState<string>('all');
  const [folderFilter, setFolderFilter] = useState<string>('all');
  const [startDate, setStartDate] = useState('');
  const [endDate, setEndDate] = useState('');

  // Selective Restore & Multi-select Checkboxes
  const [selectionMode, setSelectionMode] = useState(false);
  const [selectedManualIds, setSelectedManualIds] = useState<Set<string>>(new Set());

  // Modals & Drawers
  const [activeLightboxMedia, setActiveLightboxMedia] = useState<MediaItem | null>(null);
  const [shareMedia, setShareMedia] = useState<MediaItem | null>(null);
  const [shareCollection, setShareCollection] = useState<{ mediaIds: string[]; title: string } | null>(null);
  const [dateActionLoading, setDateActionLoading] = useState<string | null>(null);
  const [showSettingsTrash, setShowSettingsTrash] = useState(false);
  const [galleryUndoToast, setGalleryUndoToast] = useState<{ id: string; label: string } | null>(null);

  // Hidden File Input
  const fileInputRef = useRef<HTMLInputElement>(null);
  const targetUploadAlbumIdRef = useRef<string | null>(null);

  // Sync profile events
  useEffect(() => {
    const handleProfileChange = (e: CustomEvent<UserProfile>) => {
      setActiveProfile(e.detail);
      setProfiles(ProfileService.getProfiles());
    };
    window.addEventListener('vault-profile-changed' as any, handleProfileChange as any);
    return () => window.removeEventListener('vault-profile-changed' as any, handleProfileChange as any);
  }, []);

  // Public Share route check (supports /s/:token and /share/:token)
  const pathname = window.location.pathname;
  if (pathname.startsWith('/s/')) {
    const token = pathname.substring(3).replace(/\/$/, '');
    return <PublicShareView token={token} />;
  }
  if (pathname.startsWith('/share/')) {
    const token = pathname.substring(7).replace(/\/$/, '');
    return <PublicShareView token={token} />;
  }

  // Load Media
  const loadMedia = useCallback(async () => {
    if (!isAuthenticated) return;
    setLoadingMedia(true);
    try {
      const params = new URLSearchParams();
      if (searchQuery) params.set('q', searchQuery);
      if (mediaTypeFilter !== 'all') params.set('type', mediaTypeFilter);
      if (uploaderFilter !== 'all') params.set('uploaded_by', uploaderFilter);
      if (folderFilter !== 'all') params.set('album_id', folderFilter);
      if (startDate) params.set('startDate', String(new Date(startDate).getTime()));
      if (endDate) params.set('endDate', String(new Date(endDate).getTime() + 86400000));
      params.set('limit', '60');
      params.set('offset', '0');

      const res = await ApiClient.fetchWithAuth(`/api/media?${params.toString()}`);
      if (res.ok) {
        const data = await res.json() as any;
        setMedia(data.items || []);
        setHasMoreMedia(!!data.hasMore);
      } else {
        const errJson = await res.json().catch(() => ({}));
        console.error('Failed to load media:', res.status, errJson);
      }
    } catch (err) {
      console.error('Error fetching media:', err);
    } finally {
      setLoadingMedia(false);
    }
  }, [isAuthenticated, searchQuery, mediaTypeFilter, uploaderFilter, folderFilter, startDate, endDate]);

  // Load More Media (for infinite scroll)
  const loadMoreMedia = useCallback(async () => {
    if (!isAuthenticated || loadingMoreMedia || !hasMoreMedia) return;
    setLoadingMoreMedia(true);
    try {
      const params = new URLSearchParams();
      if (searchQuery) params.set('q', searchQuery);
      if (mediaTypeFilter !== 'all') params.set('type', mediaTypeFilter);
      if (uploaderFilter !== 'all') params.set('uploaded_by', uploaderFilter);
      if (folderFilter !== 'all') params.set('album_id', folderFilter);
      if (startDate) params.set('startDate', String(new Date(startDate).getTime()));
      if (endDate) params.set('endDate', String(new Date(endDate).getTime() + 86400000));
      params.set('limit', '60');
      params.set('offset', String(media.length));

      const res = await ApiClient.fetchWithAuth(`/api/media?${params.toString()}`);
      if (res.ok) {
        const data = await res.json() as any;
        const newItems = data.items || [];
        setMedia(prev => {
          const existingIds = new Set(prev.map(item => item.id));
          const uniqueNewItems = newItems.filter((item: MediaItem) => !existingIds.has(item.id));
          return [...prev, ...uniqueNewItems];
        });
        setHasMoreMedia(!!data.hasMore);
      }
    } catch (err) {
      console.error('Error loading more media:', err);
    } finally {
      setLoadingMoreMedia(false);
    }
  }, [isAuthenticated, loadingMoreMedia, hasMoreMedia, media.length, searchQuery, mediaTypeFilter, uploaderFilter, folderFilter, startDate, endDate]);

  // Load Albums
  const loadAlbums = useCallback(async () => {
    if (!isAuthenticated) return;
    setLoadingAlbums(true);
    try {
      const res = await ApiClient.fetchWithAuth('/api/albums');
      if (res.ok) {
        const data = await res.json() as Album[];
        setAlbums(data);
      } else {
        const errJson = await res.json().catch(() => ({}));
        console.error('Failed to load albums:', res.status, errJson);
      }
    } catch (err) {
      console.error('Error fetching albums:', err);
    } finally {
      setLoadingAlbums(false);
    }
  }, [isAuthenticated]);

  useEffect(() => {
    if (isAuthenticated) {
      loadMedia();
      loadAlbums();
    }
  }, [isAuthenticated, loadMedia, loadAlbums]);

  // Listen for media uploaded event (debounced to avoid refresh storms during bulk uploads)
  useEffect(() => {
    let timer: ReturnType<typeof setTimeout> | null = null;
    const handleUploaded = () => {
      if (timer) clearTimeout(timer);
      timer = setTimeout(() => {
        loadMedia();
        loadAlbums();
      }, 5000);
    };
    window.addEventListener('vault-media-uploaded', handleUploaded);
    return () => {
      window.removeEventListener('vault-media-uploaded', handleUploaded);
      if (timer) clearTimeout(timer);
    };
  }, [loadMedia, loadAlbums]);

  const handleOpenUpload = (albumId: string | null = null) => {
    targetUploadAlbumIdRef.current = albumId;
    fileInputRef.current?.click();
  };

  const handleFilesSelected = (e: React.ChangeEvent<HTMLInputElement>) => {
    const files = Array.from(e.target.files || []);
    if (files.length > 0) {
      queueUploads(files, targetUploadAlbumIdRef.current, activeProfile.name);
    }
    e.target.value = '';
  };

  const handleToggleSelectMedia = (id: string) => {
    setSelectedManualIds(prev => {
      const next = new Set(prev);
      if (next.has(id)) {
        next.delete(id);
      } else {
        next.add(id);
      }
      return next;
    });
  };

  const handleCreateAlbum = async (name: string) => {
    const res = await ApiClient.fetchWithAuth('/api/albums', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ name })
    });
    if (res.ok) {
      await loadAlbums();
    }
  };

  const handleDeleteAlbum = async (id: string) => {
    await ApiClient.fetchWithAuth(`/api/albums/${id}`, { method: 'DELETE' });
    await loadAlbums();
    await loadMedia();
  };

  const handleOrganizeAlbums = async () => {
    const res = await ApiClient.fetchWithAuth('/api/albums/organize-existing', {
      method: 'POST'
    });
    if (!res.ok) {
      const err = await res.json().catch(() => ({})) as any;
      throw new Error(err?.error || 'Failed to auto-organize folders');
    }
    const data = await res.json() as { organizedCount: number; albumsCreated: number };
    await loadAlbums();
    await loadMedia();
    return data;
  };

  const handleDeleteMedia = async (id: string) => {
    const targetItem = media.find(m => m.id === id);
    await ApiClient.fetchWithAuth(`/api/media/${id}`, { method: 'DELETE' });
    setMedia(prev => prev.filter(m => m.id !== id));
    await loadAlbums();
    window.dispatchEvent(new CustomEvent('vault-media-deleted'));
    window.dispatchEvent(new CustomEvent('vault-trash-changed'));
    setGalleryUndoToast({ id, label: targetItem?.file_name || 'Media item' });
    setTimeout(() => {
      setGalleryUndoToast(prev => (prev?.id === id ? null : prev));
    }, 8000);
  };

  const handleUndoGalleryDelete = async () => {
    if (!galleryUndoToast) return;
    const toast = galleryUndoToast;
    setGalleryUndoToast(null);
    const res = await ApiClient.fetchWithAuth('/api/trash/restore', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ ids: [toast.id], type: 'media' })
    });
    if (res.ok) {
      await loadMedia();
      await loadAlbums();
      window.dispatchEvent(new CustomEvent('vault-media-uploaded'));
      window.dispatchEvent(new CustomEvent('vault-trash-changed'));
    }
  };

  const handleUpdateMediaAlbum = async (mediaId: string, albumId: string | null) => {
    await ApiClient.fetchWithAuth(`/api/media/${mediaId}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ album_id: albumId })
    });
    setMedia(prev => prev.map(m => m.id === mediaId ? { ...m, album_id: albumId } : m));
    await loadAlbums();
  };

  if (authLoading) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-vault-950 text-slate-400">
        <div className="text-center">
          <div className="mx-auto mb-3 h-8 w-8 animate-spin rounded-full border-2 border-blue-500 border-t-transparent" />
          <p className="text-xs">Authenticating Vault...</p>
        </div>
      </div>
    );
  }

  if (!isAuthenticated) {
    return <AuthModal onLogin={login} />;
  }

  return (
    <div className="min-h-screen bg-vault-950 text-slate-100 selection:bg-blue-600 selection:text-white">
      {/* Hidden File Input for Native & Browser File Selection */}
      <input
        ref={fileInputRef}
        type="file"
        multiple
        accept="image/*,video/*"
        onChange={handleFilesSelected}
        className="hidden"
      />

      {/* Main Navigation */}
      <Navigation
        currentTab={currentTab}
        onSelectTab={(tab) => {
          setSelectedAlbum(null);
          setCurrentTab(tab);
        }}
        onOpenUpload={() => handleOpenUpload(null)}
        activeProfile={activeProfile}
        onOpenProfilePicker={() => setShowProfilePicker(true)}
      />

      {/* Main Tab Views */}
      <main>
        <ErrorBoundary key={currentTab} resetKey={currentTab} fallbackTitle="View Rendering Error">
          {currentTab === 'photos' && (
            <TimelineGrid
              media={media}
              loading={loadingMedia}
              onSelectMedia={(item) => {
                if (selectionMode) {
                  handleToggleSelectMedia(item.id);
                } else {
                  setActiveLightboxMedia(item);
                }
              }}
              searchQuery={searchQuery}
              onSearchChange={setSearchQuery}
              mediaTypeFilter={mediaTypeFilter}
              onMediaTypeChange={setMediaTypeFilter}
              uploaderFilter={uploaderFilter}
              onUploaderChange={setUploaderFilter}
              folderFilter={folderFilter}
              onFolderChange={setFolderFilter}
              albums={albums}
              profiles={profiles}
              startDate={startDate}
              endDate={endDate}
              onDateChange={(start, end) => {
                setStartDate(start);
                setEndDate(end);
              }}
              selectedMediaIds={selectedManualIds}
              onToggleSelectMedia={handleToggleSelectMedia}
              onSelectAllMedia={() => {
                setSelectedManualIds(new Set(media.map(m => m.id)));
              }}
              onClearSelection={() => {
                setSelectedManualIds(new Set());
                setSelectionMode(false);
              }}
              onRestoreSelected={() => {
                const selectedItems = media.filter(m => selectedManualIds.has(m.id));
                if (selectedItems.length > 0) {
                  queueBatchDownloads(selectedItems, 2);
                  setSelectionMode(false);
                  setSelectedManualIds(new Set());
                  setCurrentTab('transfers');
                }
              }}
              onToggleSelectionMode={() => {
                setSelectionMode(prev => {
                  if (prev) setSelectedManualIds(new Set());
                  return !prev;
                });
              }}
              onShareSelected={() => {
                if (selectedManualIds.size > 0) {
                  setShareCollection({
                    mediaIds: Array.from(selectedManualIds),
                    title: `${selectedManualIds.size} Selected Items`
                  });
                }
              }}
              onSelectDateMedia={async (dateKey, loadedItems) => {
                setDateActionLoading(dateKey);
                try {
                  const [y, m, d] = dateKey.split('-').map(Number);
                  const dayStart = new Date(y, m - 1, d, 0, 0, 0, 0).getTime();
                  const dayEnd = new Date(y, m - 1, d, 23, 59, 59, 999).getTime();
                  const params = new URLSearchParams({
                    startDate: String(dayStart),
                    endDate: String(dayEnd),
                    limit: '10000'
                  });
                  if (mediaTypeFilter !== 'all') params.append('type', mediaTypeFilter);
                  if (uploaderFilter !== 'all') params.append('uploaded_by', uploaderFilter);
                  if (folderFilter !== 'all') params.append('album_id', folderFilter);
                  const res = await ApiClient.fetchWithAuth(`/api/media?${params.toString()}`);
                  let ids = loadedItems.map(i => i.id);
                  if (res.ok) {
                    const data = await res.json() as any;
                    if (Array.isArray(data.items) && data.items.length > 0) {
                      ids = data.items.map((i: any) => i.id);
                    }
                  }
                  setSelectionMode(true);
                  setSelectedManualIds(prev => {
                    const next = new Set(prev);
                    ids.forEach(id => next.add(id));
                    return next;
                  });
                } finally {
                  setDateActionLoading(null);
                }
              }}
              onShareDateFolder={async (dateKey, loadedItems) => {
                setDateActionLoading(dateKey);
                try {
                  const [y, m, d] = dateKey.split('-').map(Number);
                  const dayStart = new Date(y, m - 1, d, 0, 0, 0, 0).getTime();
                  const dayEnd = new Date(y, m - 1, d, 23, 59, 59, 999).getTime();
                  const params = new URLSearchParams({
                    startDate: String(dayStart),
                    endDate: String(dayEnd),
                    limit: '10000'
                  });
                  if (mediaTypeFilter !== 'all') params.append('type', mediaTypeFilter);
                  if (uploaderFilter !== 'all') params.append('uploaded_by', uploaderFilter);
                  if (folderFilter !== 'all') params.append('album_id', folderFilter);
                  const res = await ApiClient.fetchWithAuth(`/api/media?${params.toString()}`);
                  let ids = loadedItems.map(i => i.id);
                  if (res.ok) {
                    const data = await res.json() as any;
                    if (Array.isArray(data.items) && data.items.length > 0) {
                      ids = data.items.map((i: any) => i.id);
                    }
                  }
                  setShareCollection({
                    mediaIds: ids,
                    title: `${dateKey} (${ids.length} items)`
                  });
                } finally {
                  setDateActionLoading(null);
                }
              }}
              dateActionLoading={dateActionLoading}
              selectionMode={selectionMode}
              hasMore={hasMoreMedia}
              onLoadMore={loadMoreMedia}
              loadingMore={loadingMoreMedia}
            />
          )}

          {currentTab === 'albums' && (
            selectedAlbum ? (
              <AlbumDetail
                album={selectedAlbum}
                onBack={() => {
                  setSelectedAlbum(null);
                  loadAlbums();
                }}
                onSelectMedia={(item) => setActiveLightboxMedia(item)}
                onDeleteAlbum={handleDeleteAlbum}
                onUploadToAlbum={(id) => handleOpenUpload(id)}
              />
            ) : (
              <AlbumGrid
                albums={albums}
                loading={loadingAlbums}
                onSelectAlbum={(album) => setSelectedAlbum(album)}
                onCreateAlbum={handleCreateAlbum}
                onOrganizeFolders={handleOrganizeAlbums}
              />
            )
          )}

          {currentTab === 'files' && (
            <DriveExplorer activeProfile={activeProfile} />
          )}

          {currentTab === 'transfers' && (
            <TransfersTab />
          )}

          {currentTab === 'settings' && (
            showSettingsTrash ? (
              <TrashView
                onBack={() => setShowSettingsTrash(false)}
                onRestored={() => {
                  loadMedia();
                  loadAlbums();
                }}
              />
            ) : (
            <div className="max-w-4xl mx-auto px-4 py-8 pb-28 space-y-8">
              <div>
                <h1 className="text-2xl font-bold tracking-tight text-white">Settings & Synchronization</h1>
                <p className="text-sm text-slate-400">Configure background camera roll sync, selective phone restore, and storage</p>
              </div>

              {/* Storage Statistics Widget */}
              <StorageStatsBar variant="detailed" />

              {/* Trash Bin Card */}
              <div className="rounded-2xl bg-vault-900 border border-vault-800 p-5 flex items-center justify-between gap-4">
                <div className="flex items-center gap-3">
                  <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-red-500/15 text-red-400">
                    <Trash2 className="h-5 w-5" />
                  </div>
                  <div>
                    <h3 className="font-semibold text-white text-sm">30-Day Trash Bin</h3>
                    <p className="text-xs text-slate-400">Restore recently deleted photos, videos, folders, and files</p>
                  </div>
                </div>
                <button
                  onClick={() => setShowSettingsTrash(true)}
                  className="rounded-xl bg-vault-800 hover:bg-vault-750 border border-vault-700 px-4 py-2 text-xs font-semibold text-white transition-colors shrink-0"
                >
                  Open Trash Bin
                </button>
              </div>

              {/* Selective Phone-Switch Restore Wizard */}
              <PhoneRestoreWizard
                media={media}
                albums={albums}
                profiles={profiles}
                selectedManualIds={selectedManualIds}
                onEnterManualSelect={() => {
                  setSelectionMode(true);
                  setCurrentTab('photos');
                }}
                onStartRestore={(itemsToRestore) => {
                  queueBatchDownloads(itemsToRestore, 2);
                }}
              />

              {/* Android Auto-Sync Panel */}
              <AutoSyncSettings
                albums={albums}
                onRefreshAlbums={loadAlbums}
              />

              {/* Disaster Recovery Backups */}
              <BackupSettings />

              {/* Upload Engine Mode (Per-Browser) */}
              <div className="rounded-2xl bg-vault-900 border border-vault-800 p-5 space-y-4">
                <div className="flex items-center justify-between gap-3">
                  <div className="flex items-center gap-3">
                    <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-emerald-600/20 text-emerald-400">
                      <Cpu className="h-5 w-5" />
                    </div>
                    <div>
                      <h3 className="font-semibold text-white text-sm">Upload Engine</h3>
                      <p className="text-xs text-slate-400">Stored per browser (other PCs & phones stay on Cloudflare Worker)</p>
                    </div>
                  </div>
                  {uploadEngine === 'local' && (
                    <div className="flex items-center gap-2">
                      {localHelperConnected === true ? (
                        <span className="flex items-center gap-1 rounded-full bg-emerald-500/10 border border-emerald-500/20 px-2.5 py-1 text-xs font-medium text-emerald-400">
                          <CheckCircle2 className="h-3.5 w-3.5" /> Connected
                        </span>
                      ) : localHelperConnected === false ? (
                        <span className="flex items-center gap-1 rounded-full bg-amber-500/10 border border-amber-500/20 px-2.5 py-1 text-xs font-medium text-amber-400">
                          <AlertCircle className="h-3.5 w-3.5" /> Not running
                        </span>
                      ) : (
                        <span className="rounded-full bg-vault-800 border border-vault-750 px-2.5 py-1 text-xs text-slate-400">
                          Checking...
                        </span>
                      )}
                      <button
                        onClick={() => refreshLocalHelperStatus()}
                        className="p-1.5 rounded-lg bg-vault-850 hover:bg-vault-800 border border-vault-750 text-slate-300 transition-colors"
                        title="Check local helper connection"
                      >
                        <RefreshCw className="h-3.5 w-3.5" />
                      </button>
                    </div>
                  )}
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <button
                    onClick={() => setUploadEngine('cloudflare')}
                    className={`text-left rounded-xl border p-3.5 transition-all ${
                      uploadEngine === 'cloudflare'
                        ? 'bg-blue-600/15 border-blue-500/60 text-white'
                        : 'bg-vault-950 border-vault-850 text-slate-400 hover:text-slate-200'
                    }`}
                  >
                    <p className="text-xs font-semibold">Cloudflare Worker (8 MB, works everywhere)</p>
                    <p className="text-[11px] text-slate-400 mt-1">Default mode. Streams safely through Cloudflare Pages.</p>
                  </button>

                  <button
                    onClick={() => setUploadEngine('local')}
                    className={`text-left rounded-xl border p-3.5 transition-all ${
                      uploadEngine === 'local'
                        ? 'bg-emerald-600/15 border-emerald-500/60 text-white'
                        : 'bg-vault-950 border-vault-850 text-slate-400 hover:text-slate-200'
                    }`}
                  >
                    <p className="text-xs font-semibold">Local Direct Helper (localhost:8765 — fast, zero Cloudflare RAM)</p>
                    <p className="text-[11px] text-slate-400 mt-1">Uploads 20 MB chunks directly from PC to Telegram. Auto-falls back if offline.</p>
                  </button>
                </div>

                {uploadEngine === 'local' && (
                  <div className="rounded-xl bg-vault-950 border border-vault-850 p-3 text-[11px] text-slate-400 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2">
                    <span>Start helper on this PC: <code className="text-slate-200 font-mono">python scripts/local_uploader.py --server</code></span>
                    {localHelperConnected === false && (
                      <span className="text-amber-400">Offline right now — uploads will use Cloudflare Worker (8 MB) until started.</span>
                    )}
                  </div>
                )}
              </div>

              {/* Engine Concurrency Settings */}
              <div className="rounded-2xl bg-vault-900 border border-vault-800 p-5 space-y-4">
                <div className="flex items-center gap-3">
                  <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-blue-600/20 text-blue-400">
                    <Sliders className="h-5 w-5" />
                  </div>
                  <div>
                    <h3 className="font-semibold text-white text-sm">Upload & Download Concurrency Pool</h3>
                    <p className="text-xs text-slate-400">Adjust parallel workers (staggered ~1.5s with 429 backoff)</p>
                  </div>
                </div>

                <div className="flex items-center justify-between p-3 rounded-xl bg-vault-950 border border-vault-850">
                  <span className="text-xs text-slate-300">Concurrent Workers:</span>
                  <div className="flex items-center gap-1.5">
                    {[1, 2, 3, 4].map(num => (
                      <button
                        key={num}
                        onClick={() => setConcurrency(num)}
                        className={`h-8 w-8 rounded-lg text-xs font-semibold transition-all ${
                          concurrency === num
                            ? 'bg-blue-600 text-white shadow-md shadow-blue-600/30'
                            : 'bg-vault-850 text-slate-400 hover:text-slate-200'
                        }`}
                      >
                        {num}
                      </button>
                    ))}
                  </div>
                </div>
              </div>

              {/* Account & Security */}
              <div className="rounded-2xl bg-vault-900 border border-vault-800 p-5 flex items-center justify-between">
                <div className="flex items-center gap-3">
                  <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-red-500/10 text-red-400">
                    <Shield className="h-5 w-5" />
                  </div>
                  <div>
                    <h3 className="font-semibold text-white text-sm">Session Security</h3>
                    <p className="text-xs text-slate-400">Lock your vault session on this device</p>
                  </div>
                </div>

                <button
                  onClick={logout}
                  className="flex items-center gap-2 rounded-xl bg-red-600/20 hover:bg-red-600/30 border border-red-500/30 px-4 py-2 text-xs font-semibold text-red-400 transition-colors"
                >
                  <LogOut className="h-4 w-4" />
                  <span>Lock Vault</span>
                </button>
              </div>
            </div>
            )
          )}
        </ErrorBoundary>
      </main>

      {/* Gallery Undo Trash Toast */}
      {galleryUndoToast && (
        <div className="fixed bottom-20 md:bottom-6 left-1/2 -translate-x-1/2 z-50 w-[92%] max-w-md">
          <div className="rounded-2xl bg-vault-900 border border-vault-750 px-4 py-3 shadow-2xl flex items-center justify-between gap-3 text-xs">
            <span className="text-slate-200 truncate">
              Moved <span className="font-semibold text-white">{galleryUndoToast.label}</span> to Trash
            </span>
            <div className="flex items-center gap-2 shrink-0">
              <button
                onClick={handleUndoGalleryDelete}
                className="flex items-center gap-1 rounded-lg bg-blue-600 hover:bg-blue-500 px-3 py-1.5 font-semibold text-white"
              >
                <RotateCcw className="h-3.5 w-3.5" />
                <span>Undo</span>
              </button>
              <button
                onClick={() => setGalleryUndoToast(null)}
                className="p-1 text-slate-400 hover:text-white"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Fullscreen Lightbox */}
      {activeLightboxMedia && (
        <Lightbox
          media={activeLightboxMedia}
          allMedia={media}
          albums={albums}
          onClose={() => setActiveLightboxMedia(null)}
          onOpenShare={(m) => setShareMedia(m)}
          onDeleteMedia={handleDeleteMedia}
          onUpdateMediaAlbum={handleUpdateMediaAlbum}
        />
      )}

      {/* Expiring Share Link Modal */}
      {shareMedia && (
        <ShareModal
          media={shareMedia}
          onClose={() => setShareMedia(null)}
        />
      )}
      {shareCollection && (
        <ShareModal
          mediaIds={shareCollection.mediaIds}
          collectionTitle={shareCollection.title}
          onClose={() => setShareCollection(null)}
        />
      )}

      {/* Floating Transfer Manager Drawer */}
      <TransferDrawer />

      {/* Netflix-Style Family Profile Picker Modal */}
      {showProfilePicker && (
        <ProfilePickerModal
          canDismiss={true}
          onSelectProfile={(profile) => {
            setActiveProfile(profile);
            sessionStorage.setItem('cloudvault_profile_picked', 'true');
            setShowProfilePicker(false);
          }}
          onDismiss={() => {
            sessionStorage.setItem('cloudvault_profile_picked', 'true');
            setShowProfilePicker(false);
          }}
        />
      )}
    </div>
  );
}

export default function App() {
  return (
    <TransferProvider>
      <VaultApp />
    </TransferProvider>
  );
}
