import { Env, MediaRecord } from '../../../utils/db';
import { getCorsHeaders, handleOptions, jsonResponse } from '../../../utils/cors';

export const onRequestOptions: PagesFunction<Env> = async (context) => {
  return handleOptions(context.request);
};

export const onRequestPost: PagesFunction<Env> = async (context) => {
  const { request, env, params } = context;
  const corsHeaders = getCorsHeaders(request);
  const mediaId = params.id as string;

  try {
    const body = await request.json().catch(() => ({})) as any;
    const thumbnailBase64 = body.thumbnail_base64 || body.thumbnail;

    if (!thumbnailBase64 || typeof thumbnailBase64 !== 'string' || !thumbnailBase64.startsWith('data:image/')) {
      return jsonResponse({ error: 'Invalid or missing thumbnail_base64 data URI' }, 400, corsHeaders);
    }

    const res = await env.DB.prepare(
      'UPDATE media SET thumbnail_base64 = ? WHERE id = ?'
    ).bind(thumbnailBase64, mediaId).run();

    if (res.meta.changes === 0) {
      return jsonResponse({ error: 'Media not found' }, 404, corsHeaders);
    }

    return jsonResponse({ success: true, id: mediaId }, 200, corsHeaders);
  } catch (err: any) {
    return jsonResponse({ error: err.message || 'Error updating thumbnail' }, 500, corsHeaders);
  }
};

export const onRequestGet: PagesFunction<Env> = async (context) => {
  const { request, env, params } = context;
  const corsHeaders = getCorsHeaders(request);
  const mediaId = params.id as string;

  try {
    const media = await env.DB.prepare(
      'SELECT thumbnail_base64 FROM media WHERE id = ?'
    ).bind(mediaId).first<MediaRecord>();

    if (!media || !media.thumbnail_base64) {
      return new Response('Thumbnail not found', { status: 404, headers: corsHeaders });
    }

    const b64Data = media.thumbnail_base64;
    // Data URI format: data:image/webp;base64,AAAA...
    const matches = b64Data.match(/^data:([A-Za-z-+\/]+);base64,(.+)$/);
    if (!matches || matches.length !== 3) {
      return new Response('Invalid thumbnail format', { status: 500, headers: corsHeaders });
    }

    const mimeType = matches[1];
    const binaryStr = atob(matches[2]);
    const len = binaryStr.length;
    const bytes = new Uint8Array(len);
    for (let i = 0; i < len; i++) {
      bytes[i] = binaryStr.charCodeAt(i);
    }

    corsHeaders.set('Content-Type', mimeType);
    corsHeaders.set('Cache-Control', 'public, max-age=31536000, immutable');

    return new Response(bytes.buffer, {
      status: 200,
      headers: corsHeaders
    });
  } catch (err: any) {
    return new Response(err.message || 'Error retrieving thumbnail', { status: 500, headers: corsHeaders });
  }
};
