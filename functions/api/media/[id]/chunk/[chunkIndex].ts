import { Env, MediaRecord, MediaChunkRecord } from '../../../../utils/db';
import { TelegramService } from '../../../../utils/telegram';
import { getCorsHeaders } from '../../../../utils/cors';

export const onRequestGet: PagesFunction<Env> = async (context) => {
  const { request, env, params } = context;
  const corsHeaders = getCorsHeaders(request);
  const mediaId = params.id as string;
  const chunkIndex = parseInt(params.chunkIndex as string, 10);

  if (!env.TELEGRAM_BOT_TOKEN || !env.TELEGRAM_CHAT_ID) {
    return new Response('Telegram credentials not configured', { status: 500, headers: corsHeaders });
  }

  try {
    const media = await env.DB.prepare(
      'SELECT mime_type, file_name FROM media WHERE id = ?'
    ).bind(mediaId).first<MediaRecord>();

    if (!media) {
      return new Response('Media not found', { status: 404, headers: corsHeaders });
    }

    const chunk = await env.DB.prepare(
      'SELECT telegram_file_id, chunk_size FROM media_chunks WHERE media_id = ? AND chunk_index = ?'
    ).bind(mediaId, chunkIndex).first<MediaChunkRecord>();

    if (!chunk) {
      return new Response('Chunk not found', { status: 404, headers: corsHeaders });
    }

    const tg = new TelegramService(env.TELEGRAM_BOT_TOKEN, env.TELEGRAM_CHAT_ID);
    const filePath = await tg.getFilePath(chunk.telegram_file_id);

    const rangeHeader = request.headers.get('Range');
    const tgResponse = await tg.fetchFileStream(filePath, rangeHeader);

    // Forward stream with CORS and content headers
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
    if (err.status === 429) {
      corsHeaders.set('Retry-After', String(err.retryAfter || 5));
      return new Response(`Rate limited: retry after ${err.retryAfter}s`, { status: 429, headers: corsHeaders });
    }
    return new Response(err.message || 'Failed to stream chunk', { status: 500, headers: corsHeaders });
  }
};
