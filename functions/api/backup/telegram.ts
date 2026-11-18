import { Env } from '../../utils/db';
import { TelegramService } from '../../utils/telegram';
import { getCorsHeaders, jsonResponse } from '../../utils/cors';

export const onRequestPost: PagesFunction<Env> = async (context) => {
  const { request, env } = context;
  const corsHeaders = getCorsHeaders(request);

  if (!env.TELEGRAM_BOT_TOKEN || !env.TELEGRAM_CHAT_ID) {
    return jsonResponse({ error: 'Telegram credentials not configured on server' }, 500, corsHeaders);
  }

  try {
    const now = Date.now();
    const albums = (await env.DB.prepare('SELECT * FROM albums').all()).results || [];
    const media = (await env.DB.prepare('SELECT * FROM media').all()).results || [];
    const media_chunks = (await env.DB.prepare('SELECT * FROM media_chunks').all()).results || [];
    const share_links = (await env.DB.prepare('SELECT * FROM share_links').all()).results || [];
    const app_settings = (await env.DB.prepare('SELECT * FROM app_settings').all()).results || [];

    const snapshot = {
      exported_at: now,
      version: '1.0.0',
      albums,
      media,
      media_chunks,
      share_links,
      app_settings
    };

    const dateStr = new Date(now).toISOString().slice(0, 10).replace(/-/g, '_');
    const filename = `vault_backup_${dateStr}.json`;
    const caption = `#DB_BACKUP_${dateStr}\nManual full database disaster-recovery backup for CloudVault.\nTotal Media: ${media.length} items | Chunks: ${media_chunks.length}`;

    const tg = new TelegramService(env.TELEGRAM_BOT_TOKEN, env.TELEGRAM_CHAT_ID);
    const result = await tg.sendJsonDocument(JSON.stringify(snapshot, null, 2), filename, caption);

    await env.DB.prepare(
      "INSERT INTO app_settings (key, value) VALUES ('last_json_backup_at', ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value"
    ).bind(String(now)).run();

    return jsonResponse({
      success: true,
      message: 'Backup JSON document sent to Telegram channel',
      file_id: result.fileId,
      message_id: result.messageId,
      timestamp: now
    }, 200, corsHeaders);
  } catch (err: any) {
    return jsonResponse({ error: err.message || 'Telegram backup failed' }, 500, corsHeaders);
  }
};
