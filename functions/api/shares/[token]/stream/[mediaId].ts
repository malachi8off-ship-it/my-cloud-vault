import { Env, MediaRecord, MediaChunkRecord } from '../../../../utils/db';
import { TelegramService } from '../../../../utils/telegram';
import { verifyShareAccessToMedia } from '../../../../utils/shares';
import { getCorsHeaders, handleOptions } from '../../../../utils/cors';

export const onRequestOptions: PagesFunction<Env> = async (context) => {
  return handleOptions(context.request);
};

export const onRequestGet: PagesFunction<Env> = async (context) => {
  const { request, env, params } = context;
  const corsHeaders = getCorsHeaders(request);
  const token = params.token as string;
  const mediaId = params.mediaId as string;

  if (!env.TELEGRAM_BOT_TOKEN || !env.TELEGRAM_CHAT_ID) {
    return new Response('Telegram credentials not configured', { status: 500, headers: corsHeaders });
  }

  try {
    const access = await verifyShareAccessToMedia(env.DB, token, mediaId);
    if (!access.valid) {
      return new Response(access.error || 'Access denied', { status: access.status || 403, headers: corsHeaders });
    }

    const url = new URL(request.url);
    if (url.searchParams.get('thumb') === '1') {
      const thumbRow = await env.DB.prepare(
        'SELECT thumbnail_base64 FROM media WHERE id = ? AND deleted_at IS NULL'
      ).bind(mediaId).first<{ thumbnail_base64: string | null }>();

      if (!thumbRow || !thumbRow.thumbnail_base64) {
        return new Response('Thumbnail not found', { status: 404, headers: corsHeaders });
      }

      const matches = thumbRow.thumbnail_base64.match(/^data:([A-Za-z0-9-+\/]+);base64,(.+)$/);
      if (!matches || matches.length !== 3) {
        return new Response('Invalid thumbnail format', { status: 500, headers: corsHeaders });
      }

      const binaryStr = atob(matches[2]);
      const bytes = new Uint8Array(binaryStr.length);
      for (let i = 0; i < binaryStr.length; i++) {
        bytes[i] = binaryStr.charCodeAt(i);
      }
      corsHeaders.set('Content-Type', matches[1] || 'image/jpeg');
      corsHeaders.set('Cache-Control', 'public, max-age=31536000, immutable');
      return new Response(bytes.buffer, { status: 200, headers: corsHeaders });
    }

    const media = await env.DB.prepare(
      'SELECT id, file_name, mime_type, file_size FROM media WHERE id = ?'
    ).bind(mediaId).first<MediaRecord>();

    if (!media) {
      return new Response('Media not found', { status: 404, headers: corsHeaders });
    }

    const chunkRows = await env.DB.prepare(
      'SELECT chunk_index, telegram_file_id, chunk_size FROM media_chunks WHERE media_id = ? ORDER BY chunk_index ASC'
    ).bind(mediaId).all<MediaChunkRecord>();

    const rawChunks = chunkRows.results || [];
    if (rawChunks.length === 0) {
      return new Response('Media chunks not found', { status: 404, headers: corsHeaders });
    }

    let offset = 0;
    const chunks = rawChunks.map((row) => {
      const size = row.chunk_size > 0 ? row.chunk_size : (rawChunks.length === 1 ? media.file_size : 0);
      const chunkStart = offset;
      const chunkEnd = offset + size - 1;
      offset += size;
      return { ...row, chunk_size: size, chunkStart, chunkEnd };
    });

    const totalSize = offset > 0 ? offset : media.file_size;
    const rangeHeader = request.headers.get('Range');
    let start = 0;
    let requestedEnd = chunks[0].chunkEnd;

    if (rangeHeader) {
      const match = rangeHeader.trim().match(/^bytes=(\d*)-(\d*)$/i);
      if (match) {
        const [, sStr, eStr] = match;
        start = sStr ? parseInt(sStr, 10) : 0;
        requestedEnd = eStr ? parseInt(eStr, 10) : totalSize - 1;
      }
    }

    if (isNaN(start) || start < 0 || start >= totalSize) {
      const headers = new Headers(corsHeaders);
      headers.set('Content-Range', `bytes */${totalSize}`);
      return new Response('Range Not Satisfiable', { status: 416, headers });
    }

    const targetChunk = chunks.find((c) => start >= c.chunkStart && start <= c.chunkEnd);
    if (!targetChunk) {
      return new Response('Range Not Satisfiable', { status: 416, headers: corsHeaders });
    }

    const sliceEnd = Math.min(requestedEnd, targetChunk.chunkEnd, totalSize - 1);
    const localStart = start - targetChunk.chunkStart;
    const localEnd = sliceEnd - targetChunk.chunkStart;
    const expectedLength = sliceEnd - start + 1;

    const tg = new TelegramService(env.TELEGRAM_BOT_TOKEN, env.TELEGRAM_CHAT_ID);
    const filePath = await tg.getFilePath(targetChunk.telegram_file_id);
    const tgResponse = await tg.fetchFileStream(filePath, `bytes=${localStart}-${localEnd}`);

    const headers = new Headers(corsHeaders);
    headers.set('Content-Type', media.mime_type || 'application/octet-stream');
    headers.set('Accept-Ranges', 'bytes');
    headers.set('Content-Range', `bytes ${start}-${sliceEnd}/${totalSize}`);
    headers.set('Content-Length', String(expectedLength));

    if (tgResponse.status === 200 && (localStart > 0 || expectedLength < targetChunk.chunk_size)) {
      const fullBuffer = await tgResponse.arrayBuffer();
      const sliced = fullBuffer.slice(localStart, localEnd + 1);
      headers.set('Content-Length', String(sliced.byteLength));
      return new Response(sliced, { status: 206, headers });
    }

    return new Response(tgResponse.body, { status: 206, headers });
  } catch (err: any) {
    return new Response(err.message || 'Failed to stream shared media', { status: 500, headers: corsHeaders });
  }
};
