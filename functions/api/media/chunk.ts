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
    const formData = await request.formData();
    const file = formData.get('file') as Blob | null;
    const fileName = (formData.get('file_name') as string) || 'chunk.bin';
    const chunkIndexStr = formData.get('chunk_index') as string;
    const totalChunksStr = formData.get('total_chunks') as string;

    if (!file) {
      return jsonResponse({ error: 'Missing chunk file data' }, 400, corsHeaders);
    }

    const chunkIndex = parseInt(chunkIndexStr || '0', 10);
    const totalChunks = parseInt(totalChunksStr || '1', 10);

    const caption = `[CloudVault Chunk ${chunkIndex + 1}/${totalChunks}] ${fileName}`;

    const tg = new TelegramService(env.TELEGRAM_BOT_TOKEN, env.TELEGRAM_CHAT_ID);
    const result = await tg.uploadDocument(file, `${fileName}.part${chunkIndex}`, caption);

    return jsonResponse({
      success: true,
      chunk_index: chunkIndex,
      telegram_file_id: result.fileId,
      telegram_message_id: result.messageId,
      chunk_size: result.fileSize
    }, 200, corsHeaders);
  } catch (err: any) {
    if (err.status === 429) {
      corsHeaders.set('Retry-After', String(err.retryAfter || 5));
      return jsonResponse({
        error: err.message,
        retry_after: err.retryAfter || 5
      }, 429, corsHeaders);
    }

    return jsonResponse({ error: err.message || 'Chunk upload failed' }, 500, corsHeaders);
  }
};
