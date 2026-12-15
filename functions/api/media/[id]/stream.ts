import { Env, MediaRecord, MediaChunkRecord } from '../../../utils/db';
import { TelegramService } from '../../../utils/telegram';
import { getCorsHeaders, handleOptions } from '../../../utils/cors';

interface ChunkWithOffset {
  chunk_index: number;
  telegram_file_id: string;
  chunk_size: number;
  chunkStart: number;
  chunkEnd: number;
}

export const onRequestOptions: PagesFunction<Env> = async (context) => {
  return handleOptions(context.request);
};

async function loadMediaAndChunks(env: Env, mediaId: string) {
  const media = await env.DB.prepare(
    'SELECT id, file_name, mime_type, file_size, is_chunked, total_chunks FROM media WHERE id = ?'
  ).bind(mediaId).first<MediaRecord>();

  if (!media) {
    return { media: null, chunks: [], totalSize: 0 };
  }

  const chunkRows = await env.DB.prepare(
    'SELECT chunk_index, telegram_file_id, chunk_size FROM media_chunks WHERE media_id = ? ORDER BY chunk_index ASC'
  ).bind(mediaId).all<MediaChunkRecord>();

  const rawChunks = chunkRows.results || [];
  const chunks: ChunkWithOffset[] = [];
  let offset = 0;

  for (const row of rawChunks) {
    const size = row.chunk_size > 0 ? row.chunk_size : (rawChunks.length === 1 ? media.file_size : 0);
    if (size <= 0) continue;
    const chunkStart = offset;
    const chunkEnd = offset + size - 1;
    chunks.push({
      chunk_index: row.chunk_index,
      telegram_file_id: row.telegram_file_id,
      chunk_size: size,
      chunkStart,
      chunkEnd
    });
    offset += size;
  }

  const totalSize = offset > 0 ? offset : media.file_size;
  return { media, chunks, totalSize };
}

export const onRequestHead: PagesFunction<Env> = async (context) => {
  const { request, env, params } = context;
  const corsHeaders = getCorsHeaders(request);
  const mediaId = params.id as string;

  try {
    const { media, totalSize } = await loadMediaAndChunks(env, mediaId);
    if (!media || totalSize <= 0) {
      return new Response('Media not found', { status: 404, headers: corsHeaders });
    }

    const headers = new Headers(corsHeaders);
    headers.set('Content-Type', media.mime_type || 'video/mp4');
    headers.set('Accept-Ranges', 'bytes');
    headers.set('Content-Length', String(totalSize));

    return new Response(null, { status: 200, headers });
  } catch (err: any) {
    return new Response(err.message || 'Failed to inspect media', { status: 500, headers: corsHeaders });
  }
};

export const onRequestGet: PagesFunction<Env> = async (context) => {
  const { request, env, params } = context;
  const corsHeaders = getCorsHeaders(request);
  const mediaId = params.id as string;

  if (!env.TELEGRAM_BOT_TOKEN || !env.TELEGRAM_CHAT_ID) {
    return new Response('Telegram credentials not configured', { status: 500, headers: corsHeaders });
  }

  try {
    const { media, chunks, totalSize } = await loadMediaAndChunks(env, mediaId);

    if (!media || chunks.length === 0 || totalSize <= 0) {
      return new Response('Media or chunks not found', { status: 404, headers: corsHeaders });
    }

    const rangeHeader = request.headers.get('Range');
    let start = 0;
    let requestedEnd = chunks[0].chunkEnd;

    if (rangeHeader) {
      const match = rangeHeader.trim().match(/^bytes=(\d*)-(\d*)$/i);
      if (!match) {
        const headers = new Headers(corsHeaders);
        headers.set('Content-Range', `bytes */${totalSize}`);
        headers.set('Accept-Ranges', 'bytes');
        return new Response('Invalid Range header', { status: 416, headers });
      }

      const [, startStr, endStr] = match;
      if (startStr === '' && endStr !== '') {
        // Suffix byte range: bytes=-N
        const suffixLength = parseInt(endStr, 10);
        if (isNaN(suffixLength) || suffixLength <= 0) {
          const headers = new Headers(corsHeaders);
          headers.set('Content-Range', `bytes */${totalSize}`);
          return new Response('Range Not Satisfiable', { status: 416, headers });
        }
        start = Math.max(0, totalSize - suffixLength);
        requestedEnd = totalSize - 1;
      } else {
        start = startStr ? parseInt(startStr, 10) : 0;
        requestedEnd = endStr ? parseInt(endStr, 10) : totalSize - 1;
      }
    }

    if (isNaN(start) || start < 0 || start >= totalSize || (!isNaN(requestedEnd) && requestedEnd < start)) {
      const headers = new Headers(corsHeaders);
      headers.set('Content-Range', `bytes */${totalSize}`);
      headers.set('Accept-Ranges', 'bytes');
      return new Response('Range Not Satisfiable', { status: 416, headers });
    }

    const targetChunk = chunks.find((c) => start >= c.chunkStart && start <= c.chunkEnd);
    if (!targetChunk) {
      const headers = new Headers(corsHeaders);
      headers.set('Content-Range', `bytes */${totalSize}`);
      headers.set('Accept-Ranges', 'bytes');
      return new Response('Range Not Satisfiable', { status: 416, headers });
    }

    // Clamp slice to the end of the target chunk so we stream from a single Telegram chunk per request
    const sliceEnd = Math.min(requestedEnd, targetChunk.chunkEnd, totalSize - 1);
    const localStart = start - targetChunk.chunkStart;
    const localEnd = sliceEnd - targetChunk.chunkStart;
    const expectedLength = sliceEnd - start + 1;

    const tg = new TelegramService(env.TELEGRAM_BOT_TOKEN, env.TELEGRAM_CHAT_ID);
    const filePath = await tg.getFilePath(targetChunk.telegram_file_id);
    const tgResponse = await tg.fetchFileStream(filePath, `bytes=${localStart}-${localEnd}`);

    if (!tgResponse.ok && tgResponse.status !== 206) {
      return new Response(`Upstream Telegram error: HTTP ${tgResponse.status}`, {
        status: tgResponse.status === 429 ? 429 : 502,
        headers: corsHeaders
      });
    }

    const responseHeaders = new Headers(corsHeaders);
    responseHeaders.set('Content-Type', media.mime_type || 'video/mp4');
    responseHeaders.set('Accept-Ranges', 'bytes');
    responseHeaders.set('Content-Range', `bytes ${start}-${sliceEnd}/${totalSize}`);
    responseHeaders.set('Content-Length', String(expectedLength));
    responseHeaders.set('Cache-Control', 'private, max-age=3600');

    // If Telegram returned 200 OK (full chunk) instead of 206, slice the requested byte range if needed
    if (tgResponse.status === 200 && (localStart > 0 || expectedLength < targetChunk.chunk_size)) {
      const fullBuffer = await tgResponse.arrayBuffer();
      const sliced = fullBuffer.slice(localStart, localEnd + 1);
      responseHeaders.set('Content-Length', String(sliced.byteLength));
      responseHeaders.set('Content-Range', `bytes ${start}-${start + sliced.byteLength - 1}/${totalSize}`);
      return new Response(sliced, {
        status: 206,
        headers: responseHeaders
      });
    }

    return new Response(tgResponse.body, {
      status: 206,
      headers: responseHeaders
    });
  } catch (err: any) {
    if (err.status === 429) {
      corsHeaders.set('Retry-After', String(err.retryAfter || 5));
      return new Response(`Rate limited: retry after ${err.retryAfter}s`, { status: 429, headers: corsHeaders });
    }
    return new Response(err.message || 'Failed to stream media', { status: 500, headers: corsHeaders });
  }
};
