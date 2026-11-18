export interface MediaItem {
  id: string;
  album_id: string | null;
  file_name: string;
  mime_type: string;
  file_size: number;
  taken_at: number;
  uploaded_at: number;
  is_chunked: number;
  total_chunks: number;
  thumbnail_base64: string | null;
  chunks?: MediaChunk[];
}

export interface MediaChunk {
  id?: number;
  chunk_index: number;
  telegram_file_id: string;
  telegram_message_id?: number;
  chunk_size: number;
}

export interface Album {
  id: string;
  name: string;
  cover_thumbnail: string | null;
  created_at: number;
  media_count?: number;
  latest_media_time?: number;
}

export interface ShareLink {
  token: string;
  media_id: string;
  created_at: number;
  expires_at: number | null;
  views_count: number;
  file_name?: string;
  mime_type?: string;
  file_size?: number;
  thumbnail_base64?: string;
}

export type TransferType = 'upload' | 'download';

export type TransferStatus = 'queued' | 'running' | 'paused' | 'completed' | 'error';

export interface TransferTask {
  id: string; // file fingerprint or media id
  type: TransferType;
  fileName: string;
  fileSize: number;
  mimeType: string;
  status: TransferStatus;
  progressBytes: number;
  totalBytes: number;
  speedBytesPerSec: number;
  error?: string;
  totalChunks: number;
  completedChunks: number;
  fileRef?: File; // for uploads
  mediaRef?: MediaItem; // for downloads
  targetAlbumId?: string | null;
}

export interface StoredChunkMeta {
  chunk_index: number;
  telegram_file_id: string;
  telegram_message_id: number;
  chunk_size: number;
}

export interface AutoSyncConfig {
  enabled: boolean;
  wifiOnly: boolean;
  chargingOnly: boolean;
  watchedFolders: string[];
  targetAlbumName: string;
  lastSyncAt: number;
}

export interface SyncLogEntry {
  timestamp: number;
  fileName: string;
  status: 'synced' | 'duplicate_skipped' | 'failed';
  error?: string;
}

export interface StorageStats {
  totalBytes: number;
  totalFiles: number;
  photoBytes: number;
  photoCount: number;
  videoBytes: number;
  videoCount: number;
  totalChunks: number;
}
