import { Env } from '../../utils/db';
import { getCorsHeaders } from '../../utils/cors';

export const onRequestGet: PagesFunction<Env> = async (context) => {
  const { request, env } = context;
  const corsHeaders = getCorsHeaders(request);

  try {
    const albums = (await env.DB.prepare('SELECT * FROM albums').all()).results || [];
    const media = (await env.DB.prepare('SELECT * FROM media').all()).results || [];
    const media_chunks = (await env.DB.prepare('SELECT * FROM media_chunks').all()).results || [];
    const share_links = (await env.DB.prepare('SELECT * FROM share_links').all()).results || [];
    const app_settings = (await env.DB.prepare('SELECT * FROM app_settings').all()).results || [];

    const snapshot = {
      exported_at: Date.now(),
      version: '1.0.0',
      albums,
      media,
      media_chunks,
      share_links,
      app_settings
    };

    const dateStr = new Date().toISOString().slice(0, 10);
    const filename = `cloudvault_backup_${dateStr}.json`;

    corsHeaders.set('Content-Type', 'application/json');
    corsHeaders.set('Content-Disposition', `attachment; filename="${filename}"`);

    return new Response(JSON.stringify(snapshot, null, 2), {
      status: 200,
      headers: corsHeaders
    });
  } catch (err: any) {
    return new Response(JSON.stringify({ error: err.message || 'Export failed' }), {
      status: 500,
      headers: corsHeaders
    });
  }
};
