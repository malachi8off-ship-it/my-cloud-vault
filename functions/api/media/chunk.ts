import { Env } from '../../utils/db';
import { TelegramService } from '../../utils/telegram';
import { getCorsHeaders, jsonResponse } from '../../utils/cors';

export const onRequestPost: PagesFunction<Env> = async (context) => {
  const { request, env } = context;
  const corsHeaders = getCorsHeaders(request);

  try {
    const botToken = env.TELEGRAM_BOT_TOKEN ? String(env.TELEGRAM_BOT_TOKEN).trim() : '';
    const chatId = env.TELEGRAM_CHAT_ID ? String(env.TELEGRAM_CHAT_ID).trim() : '';

    if (!botToken) {
      return jsonResponse({
        error: 'TELEGRAM_BOT_TOKEN is not configured on Cloudflare Pages secrets'
      }, 500, corsHeaders);
    }

    if (!chatId) {
      return jsonResponse({
        error: 'TELEGRAM_CHAT_ID is not configured on Cloudflare Pages secrets'
      }, 500, corsHeaders);
    }

    const contentType = request.headers.get('content-type') || '';
    if (!contentType.includes('multipart/form-data')) {
      return jsonResponse({
        error: `Expected multipart/form-data content-type, received: ${contentType || 'none'}`
      }, 400, corsHeaders);
    }

    let formData: FormData | null;
    try {
      formData = await request.formData();
    } catch (formErr: any) {
      return jsonResponse({
        error: `Failed to parse multipart/form-data: ${formErr.message || 'Malformed body'}`
      }, 400, corsHeaders);
    }

    const file = formData.get('file');
    if (!file || typeof (file as any).slice !== 'function') {
      return jsonResponse({
        error: 'Missing chunk file data or invalid file Blob received'
      }, 400, corsHeaders);
    }

    const fileBlob = file as Blob;
    if (fileBlob.size === 0) {
      return jsonResponse({
        error: 'Received empty 0-byte chunk payload'
      }, 400, corsHeaders);
    }

    const rawFileName = (formData.get('file_name') as string) || (file as any).name || 'chunk.bin';
    const cleanFileName = rawFileName.replace(/[/\\?%*:|"<>]/g, '_');
    const chunkIndexStr = formData.get('chunk_index') as string;
    const totalChunksStr = formData.get('total_chunks') as string;
    // Release FormData wrapper reference promptly to minimize Worker memory retention
    formData = null;

    const chunkIndex = parseInt(chunkIndexStr || '0', 10);
    const totalChunks = parseInt(totalChunksStr || '1', 10);

    const safeChunkFileName = `${cleanFileName}.part${chunkIndex}`;
    const caption = `[CloudVault Chunk ${chunkIndex + 1}/${totalChunks}] ${cleanFileName}`;

    const tg = new TelegramService(botToken, chatId);
    const result = await tg.uploadDocument(fileBlob, safeChunkFileName, caption);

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

    console.error('Error in /api/media/chunk:', err);
    const statusCode = typeof err.status === 'number' && err.status >= 400 && err.status < 600 ? err.status : 500;
    return jsonResponse({
      error: err.message || 'Chunk upload failed due to an internal server error',
      ...(err.status ? { upstream_status: err.status } : {})
    }, statusCode, corsHeaders);
  }
};
