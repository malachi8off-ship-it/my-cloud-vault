-- Cloudflare D1 Database Schema for My Cloud Vault
-- Personal Camera Roll Backup and Gallery

-- 1. Albums
CREATE TABLE IF NOT EXISTS albums (
    id TEXT PRIMARY KEY,
    name TEXT NOT NULL,
    cover_thumbnail TEXT,
    created_at INTEGER NOT NULL
);

-- 2. Media Table (Images & Videos)
CREATE TABLE IF NOT EXISTS media (
    id TEXT PRIMARY KEY,
    album_id TEXT,
    file_name TEXT NOT NULL,
    mime_type TEXT NOT NULL,
    file_size INTEGER NOT NULL,
    taken_at INTEGER NOT NULL,
    uploaded_at INTEGER NOT NULL,
    is_chunked INTEGER DEFAULT 0,
    total_chunks INTEGER DEFAULT 1,
    thumbnail_base64 TEXT,
    uploaded_by TEXT DEFAULT 'Malachi',
    FOREIGN KEY (album_id) REFERENCES albums(id) ON DELETE SET NULL
);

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
    created_at INTEGER NOT NULL,
    expires_at INTEGER, -- NULL means never expires
    views_count INTEGER DEFAULT 0,
    FOREIGN KEY (media_id) REFERENCES media(id) ON DELETE CASCADE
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
CREATE INDEX IF NOT EXISTS idx_media_chunks_media_id ON media_chunks(media_id);
CREATE INDEX IF NOT EXISTS idx_media_chunks_unique ON media_chunks(media_id, chunk_index);
CREATE INDEX IF NOT EXISTS idx_share_links_media_id ON share_links(media_id);
CREATE INDEX IF NOT EXISTS idx_share_links_expires_at ON share_links(expires_at);

-- Initial default settings
INSERT OR IGNORE INTO app_settings (key, value) VALUES ('last_json_backup_at', '0');
INSERT OR IGNORE INTO app_settings (key, value) VALUES ('version', '1.0.0');
