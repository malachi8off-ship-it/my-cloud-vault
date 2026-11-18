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
  file_name: string;
  mime_type: string;
  file_size: number;
  taken_at: number;
  uploaded_at: number;
  is_chunked: number;
  total_chunks: number;
  thumbnail_base64: string | null;
  uploaded_by?: string;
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
  media_id: string;
  created_at: number;
  expires_at: number | null;
  views_count: number;
}

/**
 * Check if automated JSON backup to Telegram should be triggered (if > 7 days since last backup)
 */
export async function checkAndTriggerAutoBackup(env: Env): Promise<void> {
  if (!env.TELEGRAM_BOT_TOKEN || !env.TELEGRAM_CHAT_ID || !env.DB) return;

  try {
    const setting = await env.DB.prepare("SELECT value FROM app_settings WHERE key = 'last_json_backup_at'").first<{ value: string }>();
    const lastBackupTime = setting ? parseInt(setting.value, 10) : 0;
    const now = Date.now();
    const SEVEN_DAYS_MS = 7 * 24 * 60 * 60 * 1000;

    if (now - lastBackupTime >= SEVEN_DAYS_MS) {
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

      await env.DB.prepare(
        "INSERT INTO app_settings (key, value) VALUES ('last_json_backup_at', ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value"
      ).bind(String(now)).run();
    }
  } catch (err) {
    console.error('Auto backup check failed:', err);
  }
}
