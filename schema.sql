-- Cloudflare D1 Database Schema for My Cloud Vault
-- Personal Camera Roll Backup and Gallery

-- 1. Albums
CREATE TABLE IF NOT EXISTS albums (
    id TEXT PRIMARY KEY,
    name TEXT NOT NULL,
    cover_thumbnail TEXT,
    created_at INTEGER NOT NULL
);

-- 2. Media Table (Images, Videos & Drive Files)
CREATE TABLE IF NOT EXISTS media (
    id TEXT PRIMARY KEY,
    album_id TEXT,
    folder_id TEXT NULL,
    in_drive INTEGER DEFAULT 0,
    is_document INTEGER DEFAULT 0,
    file_name TEXT NOT NULL,
    mime_type TEXT NOT NULL,
    file_size INTEGER NOT NULL,
    taken_at INTEGER NOT NULL,
    uploaded_at INTEGER NOT NULL,
    is_chunked INTEGER DEFAULT 0,
    total_chunks INTEGER DEFAULT 1,
    thumbnail_base64 TEXT,
    uploaded_by TEXT DEFAULT 'Malachi',
    deleted_at TEXT NULL,
    deleted_by TEXT NULL,
    FOREIGN KEY (album_id) REFERENCES albums(id) ON DELETE SET NULL
);

-- 2b. Google Drive-style Nested Folders
CREATE TABLE IF NOT EXISTS drive_folders (
    id TEXT PRIMARY KEY,
    name TEXT NOT NULL,
    parent_id TEXT NULL,
    created_by TEXT,
    created_at TEXT,
    updated_at TEXT,
    deleted_at TEXT NULL,
    deleted_by TEXT NULL
);
CREATE INDEX IF NOT EXISTS idx_drive_folders_parent ON drive_folders(parent_id);
CREATE INDEX IF NOT EXISTS idx_drive_folders_lookup ON drive_folders(parent_id, name, deleted_at);
CREATE INDEX IF NOT EXISTS idx_drive_folders_deleted_at ON drive_folders(deleted_at);

-- 3. Media Chunks (19MB chunks stored as documents in Telegram channel)
CREATE TABLE IF NOT EXISTS media_chunks (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    media_id TEXT NOT NULL,
    chunk_index INTEGER NOT NULL,
    telegram_file_id TEXT NOT NULL,
    telegram_message_id INTEGER NOT NULL,
    chunk_size INTEGER NOT NULL,
    FOREIGN KEY (media_id) REFERENCES media(id) ON DELETE CASCADE
);

-- 4. Expiring Public Share Links
CREATE TABLE IF NOT EXISTS share_links (
    token TEXT PRIMARY KEY,
    media_id TEXT NOT NULL,
    folder_id TEXT NULL,
    created_at INTEGER NOT NULL,
    expires_at INTEGER, -- NULL means never expires
    views_count INTEGER DEFAULT 0,
    FOREIGN KEY (media_id) REFERENCES media(id) ON DELETE CASCADE
);

-- 4b. Unified File & Folder Public Shares
CREATE TABLE IF NOT EXISTS shares (
    token TEXT PRIMARY KEY,
    media_id TEXT NULL,
    folder_id TEXT NULL,
    created_at INTEGER NOT NULL,
    expires_at INTEGER,
    views_count INTEGER DEFAULT 0
);

-- 5. Application Settings (Tracks last_json_backup_at and app-wide configs)
CREATE TABLE IF NOT EXISTS app_settings (
    key TEXT PRIMARY KEY,
    value TEXT NOT NULL
);

-- Indexes for high-performance queries
CREATE INDEX IF NOT EXISTS idx_media_album_id ON media(album_id);
CREATE INDEX IF NOT EXISTS idx_media_uploaded_by ON media(uploaded_by);
CREATE INDEX IF NOT EXISTS idx_media_taken_at ON media(taken_at DESC);
CREATE INDEX IF NOT EXISTS idx_media_uploaded_at ON media(uploaded_at DESC);
CREATE INDEX IF NOT EXISTS idx_media_sort ON media(COALESCE(taken_at, uploaded_at) DESC, uploaded_at DESC);
CREATE INDEX IF NOT EXISTS idx_media_file_name_size ON media(file_name, file_size);
CREATE INDEX IF NOT EXISTS idx_media_name_size_del ON media(file_name, file_size, deleted_at);
CREATE INDEX IF NOT EXISTS idx_media_folder_name_size ON media(folder_id, file_name, file_size);
CREATE INDEX IF NOT EXISTS idx_media_folder_name_size_del ON media(folder_id, file_name, file_size, deleted_at);
CREATE INDEX IF NOT EXISTS idx_media_drive_browse ON media(folder_id, in_drive, deleted_at);
CREATE INDEX IF NOT EXISTS idx_media_deleted_at ON media(deleted_at);
CREATE INDEX IF NOT EXISTS idx_media_chunks_media_id ON media_chunks(media_id);
CREATE INDEX IF NOT EXISTS idx_media_chunks_unique ON media_chunks(media_id, chunk_index);
CREATE INDEX IF NOT EXISTS idx_share_links_media_id ON share_links(media_id);
CREATE INDEX IF NOT EXISTS idx_share_links_expires_at ON share_links(expires_at);

-- Initial default settings
INSERT OR IGNORE INTO app_settings (key, value) VALUES ('last_json_backup_at', '0');
INSERT OR IGNORE INTO app_settings (key, value) VALUES ('version', '1.0.0');
