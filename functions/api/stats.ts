import { Env, ensureDriveSchema } from '../utils/db';
import { getCorsHeaders, handleOptions, jsonResponse } from '../utils/cors';

export const onRequestOptions: PagesFunction<Env> = async (context) => {
  return handleOptions(context.request);
};

export interface UploaderStat {
  name: string;
  totalBytes: number;
  totalFiles: number;
}

export interface StorageStatsResponse {
  totalBytes: number;
  totalFiles: number;
  photoBytes: number;
  photoCount: number;
  videoBytes: number;
  videoCount: number;
  totalChunks: number;
  byUploader: UploaderStat[];
}

export const onRequestGet: PagesFunction<Env> = async (context) => {
  const { request, env } = context;
  const corsHeaders = getCorsHeaders(request);

  try {
    await ensureDriveSchema(env.DB);
    const row = await env.DB.prepare(`
      SELECT
        COALESCE(SUM(file_size), 0) AS totalBytes,
        COUNT(*) AS totalFiles,
        COALESCE(SUM(CASE WHEN mime_type LIKE 'image/%' THEN file_size ELSE 0 END), 0) AS photoBytes,
        COUNT(CASE WHEN mime_type LIKE 'image/%' THEN 1 END) AS photoCount,
        COALESCE(SUM(CASE WHEN mime_type LIKE 'video/%' THEN file_size ELSE 0 END), 0) AS videoBytes,
        COUNT(CASE WHEN mime_type LIKE 'video/%' THEN 1 END) AS videoCount,
        COALESCE(SUM(total_chunks), 0) AS totalChunks
      FROM media
      WHERE deleted_at IS NULL
    `).first<{
      totalBytes: number;
      totalFiles: number;
      photoBytes: number;
      photoCount: number;
      videoBytes: number;
      videoCount: number;
      totalChunks: number;
    }>();

    const uploaderRows = await env.DB.prepare(`
      SELECT
        COALESCE(NULLIF(TRIM(uploaded_by), ''), 'Malachi') AS name,
        COALESCE(SUM(file_size), 0) AS totalBytes,
        COUNT(*) AS totalFiles
      FROM media
      WHERE deleted_at IS NULL
      GROUP BY COALESCE(NULLIF(TRIM(uploaded_by), ''), 'Malachi')
      ORDER BY totalBytes DESC
    `).all<{
      name: string;
      totalBytes: number;
      totalFiles: number;
    }>();

    const stats: StorageStatsResponse = {
      totalBytes: Number(row?.totalBytes || 0),
      totalFiles: Number(row?.totalFiles || 0),
      photoBytes: Number(row?.photoBytes || 0),
      photoCount: Number(row?.photoCount || 0),
      videoBytes: Number(row?.videoBytes || 0),
      videoCount: Number(row?.videoCount || 0),
      totalChunks: Number(row?.totalChunks || 0),
      byUploader: (uploaderRows.results || []).map(r => ({
        name: r.name,
        totalBytes: Number(r.totalBytes || 0),
        totalFiles: Number(r.totalFiles || 0)
      }))
    };

    const statsHeaders = new Headers(corsHeaders);
    statsHeaders.set('Cache-Control', 'private, max-age=15');
    return jsonResponse(stats, 200, statsHeaders);
  } catch (err: any) {
    return jsonResponse({ error: err.message || 'Failed to fetch storage stats' }, 500, corsHeaders);
  }
};
