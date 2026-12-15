import { Env, DriveFolderRecord, ensureDriveSchema } from '../../../utils/db';
import { getCorsHeaders, handleOptions, jsonResponse } from '../../../utils/cors';

export const onRequestOptions: PagesFunction<Env> = async (context) => {
  return handleOptions(context.request);
};

export const onRequestPost: PagesFunction<Env> = async (context) => {
  const { request, env } = context;
  const corsHeaders = getCorsHeaders(request);

  try {
    await ensureDriveSchema(env.DB);
    const body = await request.json().catch(() => ({})) as {
      paths?: string[][];
      root_parent_id?: string | null;
      created_by?: string;
    };

    const paths = Array.isArray(body.paths) ? body.paths : [];
    const rootParentId =
      body.root_parent_id === 'root' || body.root_parent_id === '' || !body.root_parent_id
        ? null
        : body.root_parent_id.trim();
    const createdBy =
      (body.created_by || request.headers.get('X-Uploaded-By') || 'Malachi').trim();

    if (paths.length === 0) {
      return jsonResponse({ folderMap: {} }, 200, corsHeaders);
    }

    // Load all existing folders once to resolve prefixes in memory with minimal D1 round-trips
    const allExisting = await env.DB.prepare(
      'SELECT id, name, parent_id FROM drive_folders WHERE deleted_at IS NULL'
    ).all<Pick<DriveFolderRecord, 'id' | 'name' | 'parent_id'>>();

    // Key: `${parentId || 'root'}::${name.toLowerCase()}` -> id
    const lookup = new Map<string, string>();
    for (const row of allExisting.results || []) {
      const key = `${row.parent_id || 'root'}::${row.name.trim().toLowerCase()}`;
      lookup.set(key, row.id);
    }

    const folderMap: Record<string, string> = {};
    const toInsert: { id: string; name: string; parent_id: string | null }[] = [];
    const nowIso = new Date().toISOString();

    for (const segments of paths) {
      if (!Array.isArray(segments) || segments.length === 0) continue;

      let currentParentId: string | null = rootParentId;
      const cleanSegments: string[] = [];

      for (const rawSeg of segments) {
        const seg = (rawSeg || '').trim();
        if (!seg) continue;
        cleanSegments.push(seg);

        const cacheKey = `${currentParentId || 'root'}::${seg.toLowerCase()}`;
        let folderId = lookup.get(cacheKey);

        if (!folderId) {
          folderId = crypto.randomUUID();
          lookup.set(cacheKey, folderId);
          toInsert.push({
            id: folderId,
            name: seg,
            parent_id: currentParentId
          });
        }

        currentParentId = folderId;
      }

      if (cleanSegments.length > 0 && currentParentId) {
        folderMap[cleanSegments.join('/')] = currentParentId;
      }
    }

    // Batch insert newly created folders in chunks of 50 statements (D1 batch limit safety)
    if (toInsert.length > 0) {
      const BATCH_SIZE = 50;
      for (let i = 0; i < toInsert.length; i += BATCH_SIZE) {
        const slice = toInsert.slice(i, i + BATCH_SIZE);
        const stmts = slice.map((f) =>
          env.DB.prepare(
            'INSERT INTO drive_folders (id, name, parent_id, created_by, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?)'
          ).bind(f.id, f.name, f.parent_id, createdBy, nowIso, nowIso)
        );
        await env.DB.batch(stmts);
      }
    }

    return jsonResponse({
      folderMap,
      createdCount: toInsert.length
    }, 200, corsHeaders);
  } catch (err: any) {
    return jsonResponse({ error: err.message || 'Failed to resolve folder tree' }, 500, corsHeaders);
  }
};
