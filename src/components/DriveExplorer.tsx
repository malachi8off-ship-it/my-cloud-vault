import React, { useState, useEffect, useCallback, useRef } from 'react';
import {
  Folder,
  FolderPlus,
  Upload,
  FolderUp,
  Search,
  LayoutGrid,
  List,
  ChevronRight,
  MoreVertical,
  Eye,
  Download,
  Share2,
  Pencil,
  Copy,
  FolderInput,
  Trash2,
  X,
  FileText,
  Film,
  Image as ImageIcon,
  FileArchive,
  FileCode,
  ArrowUpDown,
  Loader2,
  HardDrive,
  RotateCcw
} from 'lucide-react';
import { DriveFolder, DriveBreadcrumb, MediaItem, UserProfile } from '../types';
import { ApiClient } from '../services/api';
import { useTransfer } from '../hooks/useTransfer';
import { ShareModal } from './ShareModal';
import { TrashView } from './TrashView';

interface DriveExplorerProps {
  activeProfile: UserProfile;
}

function formatBytes(bytes: number, decimals = 2): string {
  if (!bytes || bytes === 0) return '0 B';
  const k = 1024;
  const dm = decimals < 0 ? 0 : decimals;
  const sizes = ['B', 'KB', 'MB', 'GB', 'TB'];
  const i = Math.floor(Math.log(bytes) / Math.log(k));
  return `${parseFloat((bytes / Math.pow(k, i)).toFixed(dm))} ${sizes[i]}`;
}

function getFileExtension(name: string): string {
  return (name.split('.').pop() || '').toUpperCase();
}

function getFileBadge(fileName: string, mimeType: string): { label: string; color: string } {
  const ext = getFileExtension(fileName);
  const mime = (mimeType || '').toLowerCase();
  if (mime.includes('pdf') || ext === 'PDF') return { label: 'PDF', color: 'bg-red-500/20 text-red-400 border-red-500/30' };
  if (['ZIP', 'RAR', '7Z', 'TAR', 'GZ'].includes(ext)) return { label: 'ZIP', color: 'bg-amber-500/20 text-amber-400 border-amber-500/30' };
  if (['DOC', 'DOCX', 'RTF'].includes(ext)) return { label: 'DOC', color: 'bg-blue-500/20 text-blue-400 border-blue-500/30' };
  if (['XLS', 'XLSX', 'CSV'].includes(ext)) return { label: 'XLS', color: 'bg-emerald-500/20 text-emerald-400 border-emerald-500/30' };
  if (ext === 'APK') return { label: 'APK', color: 'bg-lime-500/20 text-lime-400 border-lime-500/30' };
  if (mime.startsWith('image/')) return { label: ext || 'IMG', color: 'bg-cyan-500/20 text-cyan-400 border-cyan-500/30' };
  if (mime.startsWith('video/')) return { label: ext || 'VID', color: 'bg-purple-500/20 text-purple-400 border-purple-500/30' };
  return { label: ext || 'FILE', color: 'bg-slate-500/20 text-slate-300 border-slate-500/30' };
}

function isDocumentFile(file: File): boolean {
  const mime = (file.type || '').toLowerCase();
  if (mime.startsWith('image/') || mime.startsWith('video/')) return false;
  const ext = getFileExtension(file.name).toLowerCase();
  const mediaExts = ['jpg', 'jpeg', 'png', 'gif', 'webp', 'heic', 'heif', 'bmp', 'mp4', 'mov', 'mkv', 'webm', 'avi', 'm4v', '3gp'];
  return !mediaExts.includes(ext);
}

function isTextPreviewable(fileName: string, mimeType: string): boolean {
  const m = (mimeType || '').toLowerCase();
  if (m.startsWith('text/') || m === 'application/json' || m === 'application/xml') return true;
  const ext = getFileExtension(fileName).toLowerCase();
  return ['txt', 'md', 'json', 'csv', 'log', 'js', 'ts', 'tsx', 'jsx', 'py', 'html', 'css', 'xml', 'yml', 'yaml', 'ini', 'sh'].includes(ext);
}

export const DriveExplorer: React.FC<DriveExplorerProps> = ({ activeProfile }) => {
  const { queueDriveUploads, startDownload } = useTransfer();

  const [currentFolderId, setCurrentFolderId] = useState<string>('root');
  const [breadcrumbs, setBreadcrumbs] = useState<DriveBreadcrumb[]>([{ id: 'root', name: 'My Drive' }]);
  const [folders, setFolders] = useState<DriveFolder[]>([]);
  const [files, setFiles] = useState<MediaItem[]>([]);
  const [loading, setLoading] = useState(false);

  const [viewMode, setViewMode] = useState<'grid' | 'list'>('list');
  const [searchQuery, setSearchQuery] = useState('');
  const [sortBy, setSortBy] = useState<'name' | 'date' | 'size'>('name');

  // Upload status banner
  const [preparingUpload, setPreparingUpload] = useState<string | null>(null);

  // Modals
  const [showNewFolderModal, setShowNewFolderModal] = useState(false);
  const [newFolderName, setNewFolderName] = useState('');
  const [creatingFolder, setCreatingFolder] = useState(false);

  // Context Menu
  const [contextMenu, setContextMenu] = useState<{
    type: 'folder' | 'file';
    item: any;
    x?: number;
    y?: number;
  } | null>(null);

  // Rename Modal
  const [renameTarget, setRenameTarget] = useState<{ type: 'folder' | 'file'; item: any; value: string } | null>(null);

  // Move Modal
  const [moveTarget, setMoveTarget] = useState<{ type: 'folder' | 'file'; item: any } | null>(null);
  const [allFolders, setAllFolders] = useState<DriveFolder[]>([]);
  const [selectedMoveDest, setSelectedMoveDest] = useState<string>('root');

  // Share Modal
  const [shareTarget, setShareTarget] = useState<{ media?: MediaItem; folder?: DriveFolder } | null>(null);

  // Universal Preview Lightbox
  const [previewFile, setPreviewFile] = useState<MediaItem | null>(null);
  const [previewTextContent, setPreviewTextContent] = useState<string | null>(null);
  const [loadingPreviewText, setLoadingPreviewText] = useState(false);
  const [authToken, setAuthToken] = useState<string | null>(() => ApiClient.getSyncToken());
  const videoRef = useRef<HTMLVideoElement | null>(null);

  // Hidden file inputs
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const folderInputRef = useRef<HTMLInputElement | null>(null);

  // Trash Bin & Undo Toast
  const [showTrash, setShowTrash] = useState(false);
  const [trashCount, setTrashCount] = useState(0);
  const [undoToast, setUndoToast] = useState<{ id: string; type: 'media' | 'folder'; label: string } | null>(null);

  const loadTrashCount = useCallback(async () => {
    try {
      const res = await ApiClient.fetchWithAuth('/api/trash');
      if (res.ok) {
        const data = await res.json() as any;
        setTrashCount(Number(data.totalCount) || 0);
      }
    } catch {}
  }, []);

  useEffect(() => {
    loadTrashCount();
    const onTrashChanged = () => loadTrashCount();
    window.addEventListener('vault-trash-changed', onTrashChanged);
    return () => window.removeEventListener('vault-trash-changed', onTrashChanged);
  }, [loadTrashCount]);

  useEffect(() => {
    if (!authToken) {
      ApiClient.getToken().then((t) => {
        if (t) setAuthToken(t);
      });
    }
  }, [authToken]);

  const loadBrowse = useCallback(async () => {
    setLoading(true);
    try {
      const params = new URLSearchParams();
      params.set('folder_id', currentFolderId);
      params.set('sort', sortBy);
      if (searchQuery.trim()) params.set('q', searchQuery.trim());

      const res = await ApiClient.fetchWithAuth(`/api/drive/browse?${params.toString()}`);
      if (res.ok) {
        const data = await res.json() as any;
        setBreadcrumbs(Array.isArray(data.breadcrumbs) ? data.breadcrumbs : [{ id: 'root', name: 'My Drive' }]);
        setFolders(Array.isArray(data.folders) ? data.folders : []);
        setFiles(Array.isArray(data.files) ? data.files : []);
      }
    } catch (err) {
      console.error('Failed to browse Drive:', err);
    } finally {
      setLoading(false);
    }
  }, [currentFolderId, sortBy, searchQuery]);

  useEffect(() => {
    loadBrowse();
  }, [loadBrowse]);

  useEffect(() => {
    let timer: ReturnType<typeof setTimeout> | null = null;
    const handleRefresh = () => {
      if (timer) clearTimeout(timer);
      timer = setTimeout(() => {
        loadBrowse();
      }, 3000);
    };
    window.addEventListener('vault-drive-uploaded', handleRefresh);
    return () => {
      window.removeEventListener('vault-drive-uploaded', handleRefresh);
      if (timer) clearTimeout(timer);
    };
  }, [loadBrowse]);

  // Close context menu on outside click
  useEffect(() => {
    if (!contextMenu) return;
    const close = () => setContextMenu(null);
    window.addEventListener('click', close);
    return () => window.removeEventListener('click', close);
  }, [contextMenu]);

  // Load text content for text/code previews
  useEffect(() => {
    if (!previewFile) {
      setPreviewTextContent(null);
      return;
    }

    if (isTextPreviewable(previewFile.file_name, previewFile.mime_type)) {
      setLoadingPreviewText(true);
      ApiClient.fetchWithAuth(`/api/media/${previewFile.id}/stream`)
        .then(r => r.text())
        .then(txt => setPreviewTextContent(txt.slice(0, 250000)))
        .catch(() => setPreviewTextContent('Failed to load document preview.'))
        .finally(() => setLoadingPreviewText(false));
    } else {
      setPreviewTextContent(null);
    }
  }, [previewFile]);

  const stopPreviewVideo = useCallback(() => {
    const v = videoRef.current;
    if (v) {
      v.pause();
      v.removeAttribute('src');
      v.load();
    }
  }, []);

  const closePreview = () => {
    stopPreviewVideo();
    setPreviewFile(null);
  };

  const handleCreateFolder = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newFolderName.trim()) return;
    setCreatingFolder(true);
    try {
      const res = await ApiClient.fetchWithAuth('/api/drive/folders', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          name: newFolderName.trim(),
          parent_id: currentFolderId === 'root' ? null : currentFolderId,
          created_by: activeProfile.name
        })
      });
      if (res.ok) {
        setNewFolderName('');
        setShowNewFolderModal(false);
        await loadBrowse();
      }
    } finally {
      setCreatingFolder(false);
    }
  };

  const handleFilesUpload = (e: React.ChangeEvent<HTMLInputElement>) => {
    const selected = Array.from(e.target.files || []);
    if (selected.length === 0) return;

    const targetFolder = currentFolderId === 'root' ? null : currentFolderId;
    const items = selected.map((file) => ({
      file,
      folderId: targetFolder,
      isDocument: isDocumentFile(file)
    }));

    queueDriveUploads(items, activeProfile.name);
    e.target.value = '';
  };

  const handleFolderUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const selected = Array.from(e.target.files || []);
    if (selected.length === 0) return;

    setPreparingUpload(`Resolving folder structure for ${selected.length} files...`);
    try {
      // Collect unique relative directory paths
      const uniquePathMap = new Map<string, string[]>();
      const fileDirKeys: string[] = [];

      for (const file of selected) {
        const relPath = (file as any).webkitRelativePath || '';
        const parts = relPath.split('/').filter(Boolean);
        // Last part is filename; preceding parts are folder hierarchy
        const dirParts = parts.length > 1 ? parts.slice(0, -1) : [];
        const key = dirParts.join('/');
        fileDirKeys.push(key);
        if (dirParts.length > 0 && !uniquePathMap.has(key)) {
          uniquePathMap.set(key, dirParts);
        }
      }

      let folderMap: Record<string, string> = {};
      const pathsArray = Array.from(uniquePathMap.values());

      if (pathsArray.length > 0) {
        const res = await ApiClient.fetchWithAuth('/api/drive/folders/resolve-tree', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            paths: pathsArray,
            root_parent_id: currentFolderId === 'root' ? null : currentFolderId,
            created_by: activeProfile.name
          })
        });

        if (!res.ok) {
          throw new Error('Failed to create folder hierarchy in Drive');
        }

        const data = await res.json() as any;
        folderMap = data.folderMap || {};
      }

      const fallbackFolderId = currentFolderId === 'root' ? null : currentFolderId;
      const items = selected.map((file, idx) => {
        const dirKey = fileDirKeys[idx];
        const resolvedId = dirKey && folderMap[dirKey] ? folderMap[dirKey] : fallbackFolderId;
        return {
          file,
          folderId: resolvedId,
          isDocument: isDocumentFile(file)
        };
      });

      await loadBrowse();
      queueDriveUploads(items, activeProfile.name);
    } catch (err: any) {
      alert(err.message || 'Failed to prepare folder upload');
    } finally {
      setPreparingUpload(null);
      e.target.value = '';
    }
  };

  const handleRenameSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!renameTarget || !renameTarget.value.trim()) return;

    const endpoint = renameTarget.type === 'folder'
      ? `/api/drive/folders/${renameTarget.item.id}`
      : `/api/drive/files/${renameTarget.item.id}`;

    const body = renameTarget.type === 'folder'
      ? { name: renameTarget.value.trim() }
      : { file_name: renameTarget.value.trim() };

    const res = await ApiClient.fetchWithAuth(endpoint, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body)
    });

    if (res.ok) {
      setRenameTarget(null);
      await loadBrowse();
    }
  };

  const openMoveModal = async (type: 'folder' | 'file', item: any) => {
    setMoveTarget({ type, item });
    setSelectedMoveDest(type === 'folder' ? (item.parent_id || 'root') : (item.folder_id || 'root'));
    try {
      const res = await ApiClient.fetchWithAuth('/api/drive/folders');
      if (res.ok) {
        const data = await res.json() as any;
        setAllFolders(Array.isArray(data.folders) ? data.folders : []);
      }
    } catch {}
  };

  const handleMoveSubmit = async () => {
    if (!moveTarget) return;
    const dest = selectedMoveDest === 'root' ? null : selectedMoveDest;
    const endpoint = moveTarget.type === 'folder'
      ? `/api/drive/folders/${moveTarget.item.id}`
      : `/api/drive/files/${moveTarget.item.id}`;

    const body = moveTarget.type === 'folder'
      ? { parent_id: dest }
      : { folder_id: dest };

    const res = await ApiClient.fetchWithAuth(endpoint, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body)
    });

    if (res.ok) {
      setMoveTarget(null);
      await loadBrowse();
    } else {
      const err = await res.json().catch(() => ({})) as any;
      alert(err.error || 'Move failed');
    }
  };

  const handleCopyFile = async (file: MediaItem) => {
    const res = await ApiClient.fetchWithAuth(`/api/drive/files/${file.id}/copy`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({})
    });
    if (res.ok) {
      await loadBrowse();
    }
  };

  const handleDeleteItem = async (type: 'folder' | 'file', item: any) => {
    const label = type === 'folder' ? `folder "${item.name}" and all its contents` : `"${item.file_name}"`;
    if (!confirm(`Move ${label} to Trash? Items in Trash are kept for 30 days.`)) return;

    const endpoint = type === 'folder'
      ? `/api/drive/folders/${item.id}`
      : `/api/drive/files/${item.id}`;

    const res = await ApiClient.fetchWithAuth(endpoint, { method: 'DELETE' });
    if (res.ok) {
      await loadBrowse();
      await loadTrashCount();
      window.dispatchEvent(new CustomEvent('vault-trash-changed'));
      setUndoToast({
        id: item.id,
        type: type === 'folder' ? 'folder' : 'media',
        label: type === 'folder' ? item.name : item.file_name
      });
      setTimeout(() => {
        setUndoToast(prev => (prev?.id === item.id ? null : prev));
      }, 8000);
    }
  };

  const handleUndoTrash = async () => {
    if (!undoToast) return;
    const toast = undoToast;
    setUndoToast(null);
    const res = await ApiClient.fetchWithAuth('/api/trash/restore', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ ids: [toast.id], type: toast.type })
    });
    if (res.ok) {
      await loadBrowse();
      await loadTrashCount();
      window.dispatchEvent(new CustomEvent('vault-trash-changed'));
    }
  };

  const getStreamUrl = (fileId: string) => {
    const base = ApiClient.getFullUrl(`/api/media/${fileId}/stream`);
    return authToken
      ? `${base}?token=${encodeURIComponent(authToken)}`
      : ApiClient.getAuthenticatedUrl(`/api/media/${fileId}/stream`);
  };

  const renderFileIcon = (file: MediaItem, large = false) => {
    const mime = (file.mime_type || '').toLowerCase();
    const sizeCls = large ? 'h-10 w-10' : 'h-5 w-5';
    if (mime.startsWith('image/')) return <ImageIcon className={`${sizeCls} text-cyan-400`} />;
    if (mime.startsWith('video/')) return <Film className={`${sizeCls} text-purple-400`} />;
    if (isTextPreviewable(file.file_name, file.mime_type)) return <FileCode className={`${sizeCls} text-emerald-400`} />;
    const ext = getFileExtension(file.file_name);
    if (['ZIP', 'RAR', '7Z', 'TAR', 'GZ'].includes(ext)) return <FileArchive className={`${sizeCls} text-amber-400`} />;
    return <FileText className={`${sizeCls} text-blue-400`} />;
  };

  if (showTrash) {
    return (
      <TrashView
        onBack={() => {
          setShowTrash(false);
          loadBrowse();
          loadTrashCount();
        }}
        onRestored={() => {
          loadBrowse();
          loadTrashCount();
        }}
      />
    );
  }

  return (
    <div className="max-w-7xl mx-auto px-4 py-6 pb-28 space-y-5">
      {/* Hidden File & Directory Inputs */}
      <input
        ref={fileInputRef}
        type="file"
        multiple
        onChange={handleFilesUpload}
        className="hidden"
      />
      <input
        ref={folderInputRef}
        type="file"
        multiple
        {...({ webkitdirectory: '', directory: '' } as any)}
        onChange={handleFolderUpload}
        className="hidden"
      />

      {/* Top Action Bar */}
      <div className="rounded-2xl bg-vault-900 border border-vault-800 p-4 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-3">
            <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-blue-600/20 text-blue-500">
              <HardDrive className="h-5 w-5" />
            </div>
            <div>
              <h1 className="text-lg font-bold text-white leading-tight">CloudVault Drive</h1>
              <p className="text-xs text-slate-400">Nested folders, documents, and hard-drive backups</p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              onClick={() => setShowNewFolderModal(true)}
              className="flex items-center gap-1.5 rounded-xl bg-vault-800 hover:bg-vault-750 border border-vault-700 px-3 py-2 text-xs font-semibold text-slate-200 transition-colors"
            >
              <FolderPlus className="h-4 w-4 text-amber-400" />
              <span>New Folder</span>
            </button>

            <button
              onClick={() => fileInputRef.current?.click()}
              className="flex items-center gap-1.5 rounded-xl bg-blue-600 hover:bg-blue-500 px-3 py-2 text-xs font-semibold text-white shadow-md shadow-blue-600/20 transition-colors"
            >
              <Upload className="h-4 w-4" />
              <span>Upload Files</span>
            </button>

            <button
              onClick={() => folderInputRef.current?.click()}
              className="flex items-center gap-1.5 rounded-xl bg-indigo-600 hover:bg-indigo-500 px-3 py-2 text-xs font-semibold text-white shadow-md shadow-indigo-600/20 transition-colors"
            >
              <FolderUp className="h-4 w-4" />
              <span>Upload Folder</span>
            </button>

            <button
              onClick={() => setShowTrash(true)}
              className="flex items-center gap-1.5 rounded-xl bg-vault-800 hover:bg-vault-750 border border-vault-700 px-3 py-2 text-xs font-semibold text-slate-200 transition-colors"
            >
              <Trash2 className="h-4 w-4 text-red-400" />
              <span>Trash</span>
              {trashCount > 0 && (
                <span className="rounded-full bg-red-500/20 border border-red-500/30 px-1.5 py-0.5 text-[10px] font-bold text-red-300">
                  {trashCount}
                </span>
              )}
            </button>
          </div>
        </div>

        {/* Search, Sort & View Controls */}
        <div className="flex flex-wrap items-center justify-between gap-3 pt-2 border-t border-vault-850">
          {/* Breadcrumbs */}
          <div className="flex flex-wrap items-center gap-1 text-xs sm:text-sm min-w-0">
            {breadcrumbs.map((bc, idx) => (
              <React.Fragment key={bc.id}>
                {idx > 0 && <ChevronRight className="h-4 w-4 text-slate-600 shrink-0" />}
                <button
                  onClick={() => {
                    setSearchQuery('');
                    setCurrentFolderId(bc.id);
                  }}
                  className={`px-2 py-1 rounded-lg font-medium transition-colors truncate max-w-[160px] ${
                    idx === breadcrumbs.length - 1
                      ? 'bg-vault-800 text-white'
                      : 'text-slate-400 hover:text-white hover:bg-vault-850'
                  }`}
                >
                  {bc.name}
                </button>
              </React.Fragment>
            ))}
          </div>

          <div className="flex items-center gap-2 flex-1 sm:flex-initial justify-end">
            <div className="relative flex-1 sm:w-52">
              <Search className="absolute left-3 top-1/2 -translate-y-1/2 h-3.5 w-3.5 text-slate-400" />
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Search Drive..."
                className="w-full bg-vault-950 border border-vault-800 rounded-xl pl-8 pr-7 py-1.5 text-xs text-slate-200 placeholder:text-slate-500 focus:outline-none focus:border-blue-500"
              />
              {searchQuery && (
                <button
                  onClick={() => setSearchQuery('')}
                  className="absolute right-2 top-1/2 -translate-y-1/2 text-slate-400 hover:text-white"
                >
                  <X className="h-3.5 w-3.5" />
                </button>
              )}
            </div>

            <div className="flex items-center gap-1 bg-vault-950 border border-vault-800 rounded-xl px-2 py-1">
              <ArrowUpDown className="h-3.5 w-3.5 text-slate-400" />
              <select
                value={sortBy}
                onChange={(e) => setSortBy(e.target.value as any)}
                className="bg-transparent text-xs text-slate-200 focus:outline-none cursor-pointer"
              >
                <option value="name" className="bg-vault-900">Name</option>
                <option value="date" className="bg-vault-900">Date Modified</option>
                <option value="size" className="bg-vault-900">Size</option>
              </select>
            </div>

            <div className="flex items-center rounded-xl bg-vault-950 border border-vault-800 p-0.5">
              <button
                onClick={() => setViewMode('list')}
                className={`p-1.5 rounded-lg transition-colors ${viewMode === 'list' ? 'bg-blue-600 text-white' : 'text-slate-400 hover:text-white'}`}
                title="List View"
              >
                <List className="h-3.5 w-3.5" />
              </button>
              <button
                onClick={() => setViewMode('grid')}
                className={`p-1.5 rounded-lg transition-colors ${viewMode === 'grid' ? 'bg-blue-600 text-white' : 'text-slate-400 hover:text-white'}`}
                title="Grid View"
              >
                <LayoutGrid className="h-3.5 w-3.5" />
              </button>
            </div>
          </div>
        </div>
      </div>

      {/* Preparing Bulk Folder Upload Banner */}
      {preparingUpload && (
        <div className="rounded-xl bg-blue-600/15 border border-blue-500/30 px-4 py-3 flex items-center gap-3 text-xs text-blue-200">
          <Loader2 className="h-4 w-4 animate-spin text-blue-400 shrink-0" />
          <span>{preparingUpload}</span>
        </div>
      )}

      {/* Main Content */}
      {loading && folders.length === 0 && files.length === 0 ? (
        <div className="py-20 text-center text-slate-400">
          <Loader2 className="h-8 w-8 animate-spin text-blue-500 mx-auto mb-3" />
          <p className="text-xs">Loading Drive contents...</p>
        </div>
      ) : folders.length === 0 && files.length === 0 ? (
        <div className="rounded-2xl bg-vault-900/50 border border-dashed border-vault-800 py-16 text-center space-y-3">
          <Folder className="h-12 w-12 text-slate-600 mx-auto" />
          <div>
            <h3 className="text-base font-semibold text-white">This folder is empty</h3>
            <p className="text-xs text-slate-400 mt-1">
              Create a subfolder or upload files / entire hard-drive directories here.
            </p>
          </div>
        </div>
      ) : viewMode === 'list' ? (
        <div className="rounded-2xl bg-vault-900 border border-vault-800 overflow-hidden divide-y divide-vault-850">
          {/* Folders First */}
          {folders.map((folder) => (
            <div
              key={folder.id}
              onContextMenu={(e) => {
                e.preventDefault();
                setContextMenu({ type: 'folder', item: folder, x: e.clientX, y: e.clientY });
              }}
              className="flex items-center justify-between px-4 py-3 hover:bg-vault-850/60 transition-colors gap-3 group"
            >
              <button
                onClick={() => {
                  setSearchQuery('');
                  setCurrentFolderId(folder.id);
                }}
                className="flex items-center gap-3 min-w-0 flex-1 text-left"
              >
                <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-amber-500/15 text-amber-400 shrink-0">
                  <Folder className="h-5 w-5" />
                </div>
                <div className="min-w-0">
                  <p className="text-sm font-medium text-white truncate">{folder.name}</p>
                  <p className="text-[11px] text-slate-500">
                    {folder.item_count ?? 0} items • {folder.created_by || 'Malachi'}
                  </p>
                </div>
              </button>

              <button
                onClick={(e) => {
                  e.stopPropagation();
                  setContextMenu({ type: 'folder', item: folder, x: e.clientX, y: e.clientY });
                }}
                className="p-2 rounded-lg text-slate-400 hover:text-white hover:bg-vault-800 transition-colors"
                title="Folder actions"
              >
                <MoreVertical className="h-4 w-4" />
              </button>
            </div>
          ))}

          {/* Files */}
          {files.map((file) => {
            const badge = getFileBadge(file.file_name, file.mime_type);
            return (
              <div
                key={file.id}
                onContextMenu={(e) => {
                  e.preventDefault();
                  setContextMenu({ type: 'file', item: file, x: e.clientX, y: e.clientY });
                }}
                className="flex items-center justify-between px-4 py-3 hover:bg-vault-850/60 transition-colors gap-3"
              >
                <button
                  onClick={() => setPreviewFile(file)}
                  className="flex items-center gap-3 min-w-0 flex-1 text-left"
                >
                  {file.has_thumbnail ? (
                    <img
                      src={ApiClient.getAuthenticatedUrl(`/api/media/${file.id}/thumb`)}
                      alt={file.file_name}
                      className="h-9 w-9 rounded-lg object-cover bg-vault-950 shrink-0"
                    />
                  ) : (
                    <div className="flex h-9 w-9 items-center justify-center rounded-lg bg-vault-950 border border-vault-800 shrink-0">
                      {renderFileIcon(file)}
                    </div>
                  )}
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center gap-2">
                      <p className="text-sm font-medium text-slate-100 truncate">{file.file_name}</p>
                      <span className={`px-1.5 py-0.5 rounded text-[10px] font-bold border shrink-0 ${badge.color}`}>
                        {badge.label}
                      </span>
                    </div>
                    <p className="text-[11px] text-slate-500">
                      {formatBytes(file.file_size)} • {new Date(file.uploaded_at).toLocaleDateString()} • {file.uploaded_by || 'Malachi'}
                    </p>
                  </div>
                </button>

                <button
                  onClick={(e) => {
                    e.stopPropagation();
                    setContextMenu({ type: 'file', item: file, x: e.clientX, y: e.clientY });
                  }}
                  className="p-2 rounded-lg text-slate-400 hover:text-white hover:bg-vault-800 transition-colors"
                  title="File actions"
                >
                  <MoreVertical className="h-4 w-4" />
                </button>
              </div>
            );
          })}
        </div>
      ) : (
        /* Grid View */
        <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5 gap-3">
          {folders.map((folder) => (
            <div
              key={folder.id}
              onContextMenu={(e) => {
                e.preventDefault();
                setContextMenu({ type: 'folder', item: folder, x: e.clientX, y: e.clientY });
              }}
              className="relative rounded-2xl bg-vault-900 border border-vault-800 hover:border-blue-500/40 p-4 flex flex-col justify-between gap-3 transition-all group"
            >
              <button
                onClick={() => {
                  setSearchQuery('');
                  setCurrentFolderId(folder.id);
                }}
                className="text-left space-y-2"
              >
                <div className="flex h-11 w-11 items-center justify-center rounded-xl bg-amber-500/15 text-amber-400">
                  <Folder className="h-6 w-6" />
                </div>
                <div>
                  <p className="text-sm font-semibold text-white truncate">{folder.name}</p>
                  <p className="text-[11px] text-slate-500">{folder.item_count ?? 0} items</p>
                </div>
              </button>
              <button
                onClick={(e) => {
                  e.stopPropagation();
                  setContextMenu({ type: 'folder', item: folder, x: e.clientX, y: e.clientY });
                }}
                className="absolute top-3 right-3 p-1.5 rounded-lg text-slate-400 hover:text-white hover:bg-vault-800"
              >
                <MoreVertical className="h-4 w-4" />
              </button>
            </div>
          ))}

          {files.map((file) => {
            const badge = getFileBadge(file.file_name, file.mime_type);
            return (
              <div
                key={file.id}
                onContextMenu={(e) => {
                  e.preventDefault();
                  setContextMenu({ type: 'file', item: file, x: e.clientX, y: e.clientY });
                }}
                className="relative rounded-2xl bg-vault-900 border border-vault-800 hover:border-blue-500/40 overflow-hidden flex flex-col transition-all group"
              >
                <button
                  onClick={() => setPreviewFile(file)}
                  className="aspect-square w-full bg-vault-950 flex items-center justify-center overflow-hidden"
                >
                  {file.has_thumbnail ? (
                    <img
                      src={ApiClient.getAuthenticatedUrl(`/api/media/${file.id}/thumb`)}
                      alt={file.file_name}
                      className="h-full w-full object-cover"
                    />
                  ) : (
                    <div className="flex flex-col items-center gap-2">
                      {renderFileIcon(file, true)}
                      <span className={`px-2 py-0.5 rounded text-[10px] font-bold border ${badge.color}`}>
                        {badge.label}
                      </span>
                    </div>
                  )}
                </button>
                <div className="p-3 flex items-center justify-between gap-1">
                  <div className="min-w-0">
                    <p className="text-xs font-medium text-slate-100 truncate">{file.file_name}</p>
                    <p className="text-[10px] text-slate-500">{formatBytes(file.file_size)}</p>
                  </div>
                  <button
                    onClick={(e) => {
                      e.stopPropagation();
                      setContextMenu({ type: 'file', item: file, x: e.clientX, y: e.clientY });
                    }}
                    className="p-1 rounded-lg text-slate-400 hover:text-white hover:bg-vault-800 shrink-0"
                  >
                    <MoreVertical className="h-3.5 w-3.5" />
                  </button>
                </div>
              </div>
            );
          })}
        </div>
      )}

      {/* Context Menu Popup */}
      {contextMenu && (
        <div
          className="fixed z-50 w-48 rounded-xl bg-vault-900 border border-vault-750 p-1.5 shadow-2xl text-xs"
          style={{
            top: Math.min((contextMenu.y || 120), window.innerHeight - 280),
            left: Math.min((contextMenu.x || 120), window.innerWidth - 200)
          }}
          onClick={(e) => e.stopPropagation()}
        >
          {contextMenu.type === 'file' && (
            <>
              <button
                onClick={() => {
                  setPreviewFile(contextMenu.item);
                  setContextMenu(null);
                }}
                className="w-full flex items-center gap-2.5 px-3 py-2 rounded-lg text-slate-200 hover:bg-vault-800 text-left"
              >
                <Eye className="h-3.5 w-3.5 text-blue-400" />
                <span>Preview</span>
              </button>
              <button
                onClick={() => {
                  startDownload(contextMenu.item);
                  setContextMenu(null);
                }}
                className="w-full flex items-center gap-2.5 px-3 py-2 rounded-lg text-slate-200 hover:bg-vault-800 text-left"
              >
                <Download className="h-3.5 w-3.5 text-emerald-400" />
                <span>Download</span>
              </button>
            </>
          )}

          <button
            onClick={() => {
              if (contextMenu.type === 'folder') {
                setShareTarget({ folder: contextMenu.item });
              } else {
                setShareTarget({ media: contextMenu.item });
              }
              setContextMenu(null);
            }}
            className="w-full flex items-center gap-2.5 px-3 py-2 rounded-lg text-slate-200 hover:bg-vault-800 text-left"
          >
            <Share2 className="h-3.5 w-3.5 text-cyan-400" />
            <span>Share Link</span>
          </button>

          <button
            onClick={() => {
              setRenameTarget({
                type: contextMenu.type,
                item: contextMenu.item,
                value: contextMenu.type === 'folder' ? contextMenu.item.name : contextMenu.item.file_name
              });
              setContextMenu(null);
            }}
            className="w-full flex items-center gap-2.5 px-3 py-2 rounded-lg text-slate-200 hover:bg-vault-800 text-left"
          >
            <Pencil className="h-3.5 w-3.5 text-amber-400" />
            <span>Rename</span>
          </button>

          {contextMenu.type === 'file' && (
            <button
              onClick={() => {
                handleCopyFile(contextMenu.item);
                setContextMenu(null);
              }}
              className="w-full flex items-center gap-2.5 px-3 py-2 rounded-lg text-slate-200 hover:bg-vault-800 text-left"
            >
              <Copy className="h-3.5 w-3.5 text-indigo-400" />
              <span>Make a Copy</span>
            </button>
          )}

          <button
            onClick={() => {
              openMoveModal(contextMenu.type, contextMenu.item);
              setContextMenu(null);
            }}
            className="w-full flex items-center gap-2.5 px-3 py-2 rounded-lg text-slate-200 hover:bg-vault-800 text-left"
          >
            <FolderInput className="h-3.5 w-3.5 text-purple-400" />
            <span>Move to Folder</span>
          </button>

          <div className="my-1 border-t border-vault-800" />

          <button
            onClick={() => {
              handleDeleteItem(contextMenu.type, contextMenu.item);
              setContextMenu(null);
            }}
            className="w-full flex items-center gap-2.5 px-3 py-2 rounded-lg text-red-400 hover:bg-red-500/15 text-left"
          >
            <Trash2 className="h-3.5 w-3.5" />
            <span>Delete</span>
          </button>
        </div>
      )}

      {/* + New Folder Modal */}
      {showNewFolderModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 backdrop-blur-sm p-4">
          <form
            onSubmit={handleCreateFolder}
            className="w-full max-w-sm rounded-2xl bg-vault-900 border border-vault-800 p-6 space-y-4 shadow-2xl"
          >
            <div className="flex items-center justify-between">
              <h3 className="text-base font-bold text-white">New Folder</h3>
              <button type="button" onClick={() => setShowNewFolderModal(false)} className="text-slate-400 hover:text-white">
                <X className="h-5 w-5" />
              </button>
            </div>
            <input
              type="text"
              autoFocus
              value={newFolderName}
              onChange={(e) => setNewFolderName(e.target.value)}
              placeholder="Folder name..."
              className="w-full rounded-xl bg-vault-950 border border-vault-800 px-3 py-2.5 text-sm text-white focus:outline-none focus:border-blue-500"
            />
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setShowNewFolderModal(false)}
                className="rounded-xl bg-vault-800 px-4 py-2 text-xs font-semibold text-slate-300"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={creatingFolder || !newFolderName.trim()}
                className="rounded-xl bg-blue-600 hover:bg-blue-500 px-4 py-2 text-xs font-semibold text-white disabled:opacity-50"
              >
                {creatingFolder ? 'Creating...' : 'Create'}
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Rename Modal */}
      {renameTarget && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 backdrop-blur-sm p-4">
          <form
            onSubmit={handleRenameSubmit}
            className="w-full max-w-sm rounded-2xl bg-vault-900 border border-vault-800 p-6 space-y-4 shadow-2xl"
          >
            <div className="flex items-center justify-between">
              <h3 className="text-base font-bold text-white">Rename</h3>
              <button type="button" onClick={() => setRenameTarget(null)} className="text-slate-400 hover:text-white">
                <X className="h-5 w-5" />
              </button>
            </div>
            <input
              type="text"
              autoFocus
              value={renameTarget.value}
              onChange={(e) => setRenameTarget({ ...renameTarget, value: e.target.value })}
              className="w-full rounded-xl bg-vault-950 border border-vault-800 px-3 py-2.5 text-sm text-white focus:outline-none focus:border-blue-500"
            />
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setRenameTarget(null)}
                className="rounded-xl bg-vault-800 px-4 py-2 text-xs font-semibold text-slate-300"
              >
                Cancel
              </button>
              <button
                type="submit"
                className="rounded-xl bg-blue-600 hover:bg-blue-500 px-4 py-2 text-xs font-semibold text-white"
              >
                Save
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Move To Folder Modal */}
      {moveTarget && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 backdrop-blur-sm p-4">
          <div className="w-full max-w-md rounded-2xl bg-vault-900 border border-vault-800 p-6 space-y-4 shadow-2xl">
            <div className="flex items-center justify-between">
              <h3 className="text-base font-bold text-white">Move to Folder</h3>
              <button onClick={() => setMoveTarget(null)} className="text-slate-400 hover:text-white">
                <X className="h-5 w-5" />
              </button>
            </div>
            <p className="text-xs text-slate-400 truncate">
              Moving: <span className="text-slate-200 font-medium">{moveTarget.type === 'folder' ? moveTarget.item.name : moveTarget.item.file_name}</span>
            </p>
            <div className="max-h-60 overflow-y-auto rounded-xl bg-vault-950 border border-vault-850 divide-y divide-vault-900">
              <button
                onClick={() => setSelectedMoveDest('root')}
                className={`w-full flex items-center gap-2.5 px-3 py-2.5 text-xs text-left ${
                  selectedMoveDest === 'root' ? 'bg-blue-600/20 text-blue-400 font-semibold' : 'text-slate-300 hover:bg-vault-900'
                }`}
              >
                <HardDrive className="h-4 w-4" />
                <span>My Drive (Root)</span>
              </button>
              {allFolders
                .filter(f => !(moveTarget.type === 'folder' && f.id === moveTarget.item.id))
                .map(f => (
                  <button
                    key={f.id}
                    onClick={() => setSelectedMoveDest(f.id)}
                    className={`w-full flex items-center gap-2.5 px-3 py-2.5 text-xs text-left ${
                      selectedMoveDest === f.id ? 'bg-blue-600/20 text-blue-400 font-semibold' : 'text-slate-300 hover:bg-vault-900'
                    }`}
                  >
                    <Folder className="h-4 w-4 text-amber-400 shrink-0" />
                    <span className="truncate">{f.name}</span>
                  </button>
                ))}
            </div>
            <div className="flex justify-end gap-2">
              <button
                onClick={() => setMoveTarget(null)}
                className="rounded-xl bg-vault-800 px-4 py-2 text-xs font-semibold text-slate-300"
              >
                Cancel
              </button>
              <button
                onClick={handleMoveSubmit}
                className="rounded-xl bg-blue-600 hover:bg-blue-500 px-4 py-2 text-xs font-semibold text-white"
              >
                Move Here
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Share Modal */}
      {shareTarget && (
        <ShareModal
          media={shareTarget.media}
          folder={shareTarget.folder}
          onClose={() => setShareTarget(null)}
        />
      )}

      {/* Universal Preview Lightbox */}
      {previewFile && (
        <div className="fixed inset-0 z-50 flex flex-col bg-black/95 backdrop-blur-md">
          <div className="flex items-center justify-between px-4 py-3 border-b border-white/10 bg-black/60">
            <div className="min-w-0 pr-4">
              <h3 className="text-sm font-semibold text-white truncate">{previewFile.file_name}</h3>
              <p className="text-[11px] text-slate-400">{formatBytes(previewFile.file_size)} • {previewFile.mime_type}</p>
            </div>
            <div className="flex items-center gap-2 shrink-0">
              <button
                onClick={() => startDownload(previewFile)}
                className="flex items-center gap-1.5 rounded-xl bg-blue-600 hover:bg-blue-500 px-3.5 py-2 text-xs font-semibold text-white"
              >
                <Download className="h-3.5 w-3.5" />
                <span>Download to Device</span>
              </button>
              <button
                onClick={() => setShareTarget({ media: previewFile })}
                className="p-2 rounded-xl bg-white/10 hover:bg-white/20 text-white"
                title="Share Link"
              >
                <Share2 className="h-4 w-4" />
              </button>
              <button
                onClick={closePreview}
                className="p-2 rounded-xl bg-white/10 hover:bg-white/20 text-white"
                title="Close"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
          </div>

          <div className="flex-1 flex items-center justify-center p-4 overflow-auto">
            {previewFile.mime_type.toLowerCase().startsWith('video/') ? (
              <video
                ref={videoRef}
                key={previewFile.id}
                src={getStreamUrl(previewFile.id)}
                poster={previewFile.thumbnail_base64 || undefined}
                controls
                autoPlay
                playsInline
                preload="metadata"
                className="max-h-[82vh] max-w-[92vw] rounded-xl bg-black shadow-2xl"
              />
            ) : previewFile.mime_type.toLowerCase().startsWith('image/') ? (
              <img
                src={getStreamUrl(previewFile.id)}
                alt={previewFile.file_name}
                className="max-h-[82vh] max-w-[92vw] rounded-xl object-contain shadow-2xl"
              />
            ) : (previewFile.mime_type.toLowerCase() === 'application/pdf' || getFileExtension(previewFile.file_name) === 'PDF') ? (
              <iframe
                src={getStreamUrl(previewFile.id)}
                title={previewFile.file_name}
                className="w-full max-w-5xl h-[82vh] rounded-xl bg-white shadow-2xl"
              />
            ) : isTextPreviewable(previewFile.file_name, previewFile.mime_type) ? (
              <div className="w-full max-w-4xl max-h-[82vh] overflow-auto rounded-2xl bg-vault-900 border border-vault-800 p-5 shadow-2xl">
                {loadingPreviewText ? (
                  <div className="py-12 text-center text-slate-400 text-xs">
                    <Loader2 className="h-6 w-6 animate-spin mx-auto mb-2 text-blue-500" />
                    Loading document...
                  </div>
                ) : (
                  <pre className="text-xs font-mono text-slate-200 whitespace-pre-wrap break-words leading-relaxed">
                    {previewTextContent}
                  </pre>
                )}
              </div>
            ) : (
              <div className="rounded-2xl bg-vault-900 border border-vault-800 p-8 text-center max-w-md space-y-4">
                <div className="mx-auto flex h-16 w-16 items-center justify-center rounded-2xl bg-vault-950 border border-vault-800">
                  {renderFileIcon(previewFile, true)}
                </div>
                <div>
                  <h4 className="font-semibold text-white">{previewFile.file_name}</h4>
                  <p className="text-xs text-slate-400 mt-1">
                    {getFileExtension(previewFile.file_name)} File • {formatBytes(previewFile.file_size)}
                  </p>
                </div>
                <button
                  onClick={() => startDownload(previewFile)}
                  className="inline-flex items-center gap-2 rounded-xl bg-blue-600 hover:bg-blue-500 px-5 py-2.5 text-xs font-semibold text-white"
                >
                  <Download className="h-4 w-4" />
                  <span>Download to Device</span>
                </button>
              </div>
            )}
          </div>
        </div>
      )}
      {/* Undo Trash Toast */}
      {undoToast && (
        <div className="fixed bottom-20 md:bottom-6 left-1/2 -translate-x-1/2 z-50 w-[92%] max-w-md">
          <div className="rounded-2xl bg-vault-900 border border-vault-750 px-4 py-3 shadow-2xl flex items-center justify-between gap-3 text-xs">
            <span className="text-slate-200 truncate">
              Moved <span className="font-semibold text-white">{undoToast.label}</span> to Trash
            </span>
            <div className="flex items-center gap-2 shrink-0">
              <button
                onClick={handleUndoTrash}
                className="flex items-center gap-1 rounded-lg bg-blue-600 hover:bg-blue-500 px-3 py-1.5 font-semibold text-white"
              >
                <RotateCcw className="h-3.5 w-3.5" />
                <span>Undo</span>
              </button>
              <button
                onClick={() => setUndoToast(null)}
                className="p-1 text-slate-400 hover:text-white"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
