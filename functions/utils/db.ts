// Cloudflare D1 Database helpers and models
import { TelegramService } from './telegram';

export interface Env {
  DB: D1Database;
  APP_PASSWORD?: string;
  TELEGRAM_BOT_TOKEN?: string;
  TELEGRAM_CHAT_ID?: string;
}

export interface MediaRecord {
  id: string;
  album_id: string | null;
  folder_id?: string | null;
  in_drive?: number;
  is_document?: number;
  file_name: string;
  mime_type: string;
  file_size: number;
  taken_at: number;
  uploaded_at: number;
  is_chunked: number;
  total_chunks: number;
  thumbnail_base64: string | null;
  uploaded_by?: string;
  deleted_at?: string | null;
  deleted_by?: string | null;
}

export interface DriveFolderRecord {
  id: string;
  name: string;
  parent_id: string | null;
  created_by: string | null;
  created_at: string;
  updated_at: string;
  deleted_at?: string | null;
  deleted_by?: string | null;
}

export interface MediaChunkRecord {
  id: number;
  media_id: string;
  chunk_index: number;
  telegram_file_id: string;
  telegram_message_id: number;
  chunk_size: number;
}

export interface AlbumRecord {
  id: string;
  name: string;
  cover_thumbnail: string | null;
  created_at: number;
}

export interface ShareLinkRecord {
  token: string;
  media_id: string | null;
  folder_id?: string | null;
  title?: string | null;
  created_at: number;
  expires_at: number | null;
  views_count: number;
}

let driveSchemaEnsured = false;

/**
 * Safely ensure Drive tables, columns, and indexes exist on existing D1 databases.
 * Runs at most once per Worker isolate cold start.
 */
export async function ensureDriveSchema(db: D1Database): Promise<void> {
  if (driveSchemaEnsured) return;

  try {
    await db.prepare(`
      CREATE TABLE IF NOT EXISTS drive_folders (
        id TEXT PRIMARY KEY,
        name TEXT NOT NULL,
        parent_id TEXT NULL,
        created_by TEXT,
        created_at TEXT,
        updated_at TEXT
      )
    `).run();

    await db.prepare('CREATE INDEX IF NOT EXISTS idx_drive_folders_parent ON drive_folders(parent_id)').run();

    await db.prepare(`
      CREATE TABLE IF NOT EXISTS share_items (
        token TEXT NOT NULL,
        media_id TEXT NOT NULL,
        sort_order INTEGER DEFAULT 0,
        PRIMARY KEY (token, media_id)
      )
    `).run();

    await db.prepare('CREATE INDEX IF NOT EXISTS idx_share_items_token ON share_items(token)').run();

    const alterStatements = [
      'ALTER TABLE media ADD COLUMN folder_id TEXT NULL',
      'ALTER TABLE media ADD COLUMN in_drive INTEGER DEFAULT 0',
      'ALTER TABLE media ADD COLUMN is_document INTEGER DEFAULT 0',
      'ALTER TABLE media ADD COLUMN deleted_at TEXT NULL',
      'ALTER TABLE media ADD COLUMN deleted_by TEXT NULL',
      'ALTER TABLE drive_folders ADD COLUMN deleted_at TEXT NULL',
      'ALTER TABLE drive_folders ADD COLUMN deleted_by TEXT NULL',
      'ALTER TABLE share_links ADD COLUMN folder_id TEXT NULL',
      'ALTER TABLE shares ADD COLUMN title TEXT NULL'
    ];

    for (const sql of alterStatements) {
      try {
        await db.prepare(sql).run();
      } catch {
        // Column already exists; ignore
      }
    }

    await db.prepare(
      'CREATE INDEX IF NOT EXISTS idx_media_folder_name_size ON media(folder_id, file_name, file_size)'
    ).run();
    await db.prepare(
      'CREATE INDEX IF NOT EXISTS idx_media_folder_name_size_del ON media(folder_id, file_name, file_size, deleted_at)'
    ).run();
    await db.prepare(
      'CREATE INDEX IF NOT EXISTS idx_media_drive_browse ON media(folder_id, in_drive, deleted_at)'
    ).run();
    await db.prepare(
      'CREATE INDEX IF NOT EXISTS idx_media_name_size_del ON media(file_name, file_size, deleted_at)'
    ).run();
    await db.prepare(
      'CREATE INDEX IF NOT EXISTS idx_drive_folders_lookup ON drive_folders(parent_id, name, deleted_at)'
    ).run();
    await db.prepare(
      'CREATE INDEX IF NOT EXISTS idx_media_deleted_at ON media(deleted_at)'
    ).run();
    await db.prepare(
      'CREATE INDEX IF NOT EXISTS idx_drive_folders_deleted_at ON drive_folders(deleted_at)'
    ).run();

    await db.prepare(`
      CREATE TABLE IF NOT EXISTS shares (
        token TEXT PRIMARY KEY,
        media_id TEXT NULL,
        folder_id TEXT NULL,
        created_at INTEGER NOT NULL,
        expires_at INTEGER,
        views_count INTEGER DEFAULT 0
      )
    `).run();

    try {
      await db.prepare('ALTER TABLE shares ADD COLUMN folder_id TEXT NULL').run();
    } catch {
      // Column already exists
    }

    driveSchemaEnsured = true;
  } catch (err) {
    console.warn('ensureDriveSchema warning:', err);
  }
}

let lastPurgeCheckMemory = 0;
let lastBackupCheckMemory = 0;

/**
 * Opportunistically purge Trash items older than 30 days (at most once every 6 hours).
 */
export async function purgeExpiredTrash(env: Env): Promise<void> {
  if (!env.DB) return;

  const SIX_HOURS_MS = 6 * 60 * 60 * 1000;
  const now = Date.now();
  if (now - lastPurgeCheckMemory < SIX_HOURS_MS) {
    return;
  }
  lastPurgeCheckMemory = now;

  try {
    await ensureDriveSchema(env.DB);

    const setting = await env.DB.prepare(
      "SELECT value FROM app_settings WHERE key = 'last_trash_purge_at'"
    ).first<{ value: string }>();

    const lastPurge = setting ? parseInt(setting.value, 10) : 0;
    if (!isNaN(lastPurge) && now - lastPurge < SIX_HOURS_MS) {
      return;
    }

    await env.DB.prepare(
      "INSERT INTO app_settings (key, value) VALUES ('last_trash_purge_at', ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value"
    ).bind(String(now)).run();

    // Find expired media items
    const expiredMedia = await env.DB.prepare(
      "SELECT id FROM media WHERE deleted_at IS NOT NULL AND deleted_at <= datetime('now', '-30 days') LIMIT 200"
    ).all<{ id: string }>();

    const mediaIds = (expiredMedia.results || []).map((r) => r.id);
    if (mediaIds.length > 0) {
      if (env.TELEGRAM_BOT_TOKEN && env.TELEGRAM_CHAT_ID) {
        const ph = mediaIds.map(() => '?').join(',');
        const chunkRows = await env.DB.prepare(
          `SELECT telegram_message_id FROM media_chunks WHERE media_id IN (${ph})`
        ).bind(...mediaIds).all<{ telegram_message_id: number }>();

        const tg = new TelegramService(env.TELEGRAM_BOT_TOKEN, env.TELEGRAM_CHAT_ID);
        const msgIds = (chunkRows.results || []).map((c) => c.telegram_message_id).filter(Boolean);
        await Promise.allSettled(msgIds.slice(0, 50).map((id) => tg.deleteMessage(id)));
      }

      for (let i = 0; i < mediaIds.length; i += 50) {
        const slice = mediaIds.slice(i, i + 50);
        const ph = slice.map(() => '?').join(',');
        await env.DB.prepare(`DELETE FROM media_chunks WHERE media_id IN (${ph})`).bind(...slice).run();
        await env.DB.prepare(`DELETE FROM media WHERE id IN (${ph})`).bind(...slice).run();
      }
    }

    // Delete expired trashed folders
    await env.DB.prepare(
      "DELETE FROM drive_folders WHERE deleted_at IS NOT NULL AND deleted_at <= datetime('now', '-30 days')"
    ).run();
  } catch (err) {
    console.warn('purgeExpiredTrash warning:', err);
  }
}

/**
 * Check if automated JSON backup to Telegram should be triggered (if > 7 days since last backup)
 */
export async function checkAndTriggerAutoBackup(env: Env): Promise<void> {
  if (!env.TELEGRAM_BOT_TOKEN || !env.TELEGRAM_CHAT_ID || !env.DB) return;

  const ONE_HOUR_MS = 60 * 60 * 1000;
  const now = Date.now();
  if (now - lastBackupCheckMemory < ONE_HOUR_MS) {
    return;
  }
  lastBackupCheckMemory = now;

  try {
    const setting = await env.DB.prepare("SELECT value FROM app_settings WHERE key = 'last_json_backup_at'").first<{ value: string }>();
    const lastBackupTime = setting ? parseInt(setting.value, 10) : 0;
    const SEVEN_DAYS_MS = 7 * 24 * 60 * 60 * 1000;

    if (now - lastBackupTime >= SEVEN_DAYS_MS) {
      // Claim the backup timestamp immediately before exporting to prevent concurrent races
      await env.DB.prepare(
        "INSERT INTO app_settings (key, value) VALUES ('last_json_backup_at', ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value"
      ).bind(String(now)).run();

      // Export full DB
      const albums = (await env.DB.prepare("SELECT * FROM albums").all()).results;
      const media = (await env.DB.prepare("SELECT * FROM media").all()).results;
      const media_chunks = (await env.DB.prepare("SELECT * FROM media_chunks").all()).results;
      const share_links = (await env.DB.prepare("SELECT * FROM share_links").all()).results;
      const app_settings = (await env.DB.prepare("SELECT * FROM app_settings").all()).results;

      const snapshot = {
        exported_at: now,
        version: "1.0.0",
        albums,
        media,
        media_chunks,
        share_links,
        app_settings
      };

      const dateStr = new Date(now).toISOString().slice(0, 10).replace(/-/g, '_');
      const filename = `vault_backup_${dateStr}.json`;
      const caption = `#DB_BACKUP_${dateStr}\nAutomated 7-day database snapshot for CloudVault disaster recovery.`;

      const tg = new TelegramService(env.TELEGRAM_BOT_TOKEN, env.TELEGRAM_CHAT_ID);
      await tg.sendJsonDocument(JSON.stringify(snapshot, null, 2), filename, caption);
    }
  } catch (err) {
    console.error('Auto backup check failed:', err);
  }
}
