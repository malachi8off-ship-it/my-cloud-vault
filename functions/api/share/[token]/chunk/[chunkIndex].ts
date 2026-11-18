import { Env, MediaRecord, ShareLinkRecord, MediaChunkRecord } from '../../../../utils/db';
import { TelegramService } from '../../../../utils/telegram';
import { getCorsHeaders } from '../../../../utils/cors';

export const onRequestGet: PagesFunction<Env> = async (context) => {
  const { request, env, params } = context;
  const corsHeaders = getCorsHeaders(request);
  const token = params.token as string;
  const chunkIndex = parseInt(params.chunkIndex as string, 10);

  if (!env.TELEGRAM_BOT_TOKEN || !env.TELEGRAM_CHAT_ID) {
    return new Response('Server configuration error', { status: 500, headers: corsHeaders });
  }

  try {
    const share = await env.DB.prepare(
      'SELECT media_id, expires_at FROM share_links WHERE token = ?'
    ).bind(token).first<ShareLinkRecord>();

    if (!share) {
      return new Response('Share not found', { status: 404, headers: corsHeaders });
    }

    if (share.expires_at !== null && Date.now() > share.expires_at) {
      return new Response('Share link has expired', { status: 410, headers: corsHeaders });
    }

    const media = await env.DB.prepare(
      'SELECT mime_type, file_name FROM media WHERE id = ?'
    ).bind(share.media_id).first<MediaRecord>();

    if (!media) {
      return new Response('Media not found', { status: 404, headers: corsHeaders });
    }

    const chunk = await env.DB.prepare(
      'SELECT telegram_file_id, chunk_size FROM media_chunks WHERE media_id = ? AND chunk_index = ?'
    ).bind(share.media_id, chunkIndex).first<MediaChunkRecord>();

    if (!chunk) {
      return new Response('Chunk not found', { status: 404, headers: corsHeaders });
    }

    const tg = new TelegramService(env.TELEGRAM_BOT_TOKEN, env.TELEGRAM_CHAT_ID);
    const filePath = await tg.getFilePath(chunk.telegram_file_id);

    const rangeHeader = request.headers.get('Range');
    const tgResponse = await tg.fetchFileStream(filePath, rangeHeader);

    const responseHeaders = new Headers(tgResponse.headers);
    corsHeaders.forEach((val, key) => responseHeaders.set(key, val));
    responseHeaders.set('Content-Type', media.mime_type || 'application/octet-stream');
    responseHeaders.set('Accept-Ranges', 'bytes');
    responseHeaders.set('Cache-Control', 'public, max-age=86400');

    return new Response(tgResponse.body, {
      status: tgResponse.status,
      statusText: tgResponse.statusText,
      headers: responseHeaders
    });
  } catch (err: any) {
    return new Response(err.message || 'Failed to stream chunk', { status: 500, headers: corsHeaders });
  }
};
