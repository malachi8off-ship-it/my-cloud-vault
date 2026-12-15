import { Env, MediaRecord, ensureDriveSchema } from '../../../utils/db';
import { TelegramService } from '../../../utils/telegram';
import { getCorsHeaders, handleOptions, jsonResponse } from '../../../utils/cors';

export const onRequestOptions: PagesFunction<Env> = async (context) => {
  return handleOptions(context.request);
};

export const onRequestPatch: PagesFunction<Env> = async (context) => {
  const { request, env, params } = context;
  const corsHeaders = getCorsHeaders(request);
  const fileId = params.id as string;

  try {
    await ensureDriveSchema(env.DB);
    const existing = await env.DB.prepare(
      'SELECT id, file_name, folder_id FROM media WHERE id = ?'
    ).bind(fileId).first<MediaRecord>();

    if (!existing) {
      return jsonResponse({ error: 'File not found' }, 404, corsHeaders);
    }

    const body = await request.json().catch(() => ({})) as {
      file_name?: string;
      folder_id?: string | null;
    };

    const nextName = body.file_name !== undefined ? body.file_name.trim() : existing.file_name;
    if (!nextName) {
      return jsonResponse({ error: 'File name cannot be empty' }, 400, corsHeaders);
    }

    let nextFolderId = existing.folder_id ?? null;
    if (body.folder_id !== undefined) {
      nextFolderId =
        body.folder_id === 'root' || body.folder_id === '' || body.folder_id === null
          ? null
          : body.folder_id.trim();
    }

    await env.DB.prepare(
      'UPDATE media SET file_name = ?, folder_id = ?, in_drive = 1 WHERE id = ?'
    ).bind(nextName, nextFolderId, fileId).run();

    return jsonResponse({
      success: true,
      file: {
        ...existing,
        file_name: nextName,
        folder_id: nextFolderId
      }
    }, 200, corsHeaders);
  } catch (err: any) {
    return jsonResponse({ error: err.message || 'Failed to update file' }, 500, corsHeaders);
  }
};

export const onRequestDelete: PagesFunction<Env> = async (context) => {
  const { request, env, params } = context;
  const corsHeaders = getCorsHeaders(request);
  const fileId = params.id as string;

  try {
    await ensureDriveSchema(env.DB);
    const existing = await env.DB.prepare('SELECT id FROM media WHERE id = ?').bind(fileId).first();
    if (!existing) {
      return jsonResponse({ error: 'File not found' }, 404, corsHeaders);
    }

    if (env.TELEGRAM_BOT_TOKEN && env.TELEGRAM_CHAT_ID) {
      const chunks = await env.DB.prepare(
        'SELECT telegram_message_id FROM media_chunks WHERE media_id = ?'
      ).bind(fileId).all<{ telegram_message_id: number }>();

      const tg = new TelegramService(env.TELEGRAM_BOT_TOKEN, env.TELEGRAM_CHAT_ID);
      const msgIds = (chunks.results || []).map((c) => c.telegram_message_id).filter(Boolean);
      if (msgIds.length > 0) {
        context.waitUntil(Promise.allSettled(msgIds.map((m) => tg.deleteMessage(m))));
      }
    }

    await env.DB.prepare('DELETE FROM media_chunks WHERE media_id = ?').bind(fileId).run();
    await env.DB.prepare('DELETE FROM media WHERE id = ?').bind(fileId).run();

    return jsonResponse({ success: true }, 200, corsHeaders);
  } catch (err: any) {
    return jsonResponse({ error: err.message || 'Failed to delete file' }, 500, corsHeaders);
  }
};
