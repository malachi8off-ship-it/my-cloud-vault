// Telegram Bot API Integration for Unlimited Uncompressed Media Storage

export interface TelegramUploadResult {
  fileId: string;
  messageId: number;
  fileSize: number;
}

export interface TelegramFileMetadata {
  file_id: string;
  file_path: string;
  file_size?: number;
}

export class TelegramService {
  private botToken: string;
  private chatId: string;
  private baseUrl: string;
  private fileBaseUrl: string;

  constructor(botToken: string, chatId: string) {
    this.botToken = botToken.trim();
    this.chatId = chatId.trim();
    this.baseUrl = `https://api.telegram.org/bot${this.botToken}`;
    this.fileBaseUrl = `https://api.telegram.org/file/bot${this.botToken}`;
  }

  /**
   * Upload a chunk as an uncompressed document via sendDocument.
   * Supports FormData with blob/file and preserves exact bytes.
   */
  async uploadDocument(
    fileBlob: Blob,
    fileName: string,
    caption?: string
  ): Promise<TelegramUploadResult> {
    const safeFileName = fileName && fileName.trim() ? fileName.trim() : 'chunk.bin';
    let formData: FormData | null = new FormData();
    formData.append('chat_id', this.chatId);
    formData.append('disable_notification', 'true');
    // Explicitly pass fileName parameter so Telegram receives a valid file part
    formData.append('document', fileBlob, safeFileName);
    if (caption) {
      formData.append('caption', caption);
    }

    let response: Response;
    try {
      response = await fetch(`${this.baseUrl}/sendDocument`, {
        method: 'POST',
        body: formData
      });
    } catch (networkErr: any) {
      formData = null;
      const err: any = new Error(`Failed to connect to Telegram Bot API: ${networkErr.message || 'Network error'}`);
      err.status = 502;
      throw err;
    } finally {
      formData = null;
    }

    if (response.status === 429) {
      const errorJson = await response.json().catch(() => ({})) as any;
      const retryAfter = errorJson?.parameters?.retry_after || 5;
      const err: any = new Error(`Telegram Rate Limit (429): Retry after ${retryAfter}s`);
      err.status = 429;
      err.retryAfter = retryAfter;
      throw err;
    }

    let data: any;
    try {
      data = await response.json();
    } catch {
      const err: any = new Error(`Telegram sendDocument returned invalid non-JSON response (HTTP ${response.status})`);
      err.status = response.status >= 500 ? response.status : 502;
      throw err;
    }

    if (!data.ok || !data.result) {
      const desc = data.description || `HTTP ${response.status} from Telegram`;
      const err: any = new Error(`Telegram API Error: ${desc}`);
      if (response.status >= 400) {
        err.status = response.status;
      }
      throw err;
    }

    const doc = data.result.document;
    if (!doc || !doc.file_id) {
      throw new Error('Telegram sendDocument response did not contain document file_id');
    }

    return {
      fileId: doc.file_id,
      messageId: data.result.message_id,
      fileSize: doc.file_size || fileBlob.size
    };
  }

  /**
   * Get direct download file path from Telegram getFile API
   */
  async getFilePath(fileId: string): Promise<string> {
    const response = await fetch(`${this.baseUrl}/getFile?file_id=${encodeURIComponent(fileId)}`);
    if (response.status === 429) {
      const errorJson = await response.json().catch(() => ({})) as any;
      const retryAfter = errorJson?.parameters?.retry_after || 5;
      const err: any = new Error(`Telegram Rate Limit (429): Retry after ${retryAfter}s`);
      err.status = 429;
      err.retryAfter = retryAfter;
      throw err;
    }

    let data: any;
    try {
      data = await response.json();
    } catch {
      throw new Error(`Telegram getFile returned non-JSON response (HTTP ${response.status})`);
    }

    if (!data.ok || !data.result?.file_path) {
      throw new Error(`Telegram getFile failed: ${data.description || 'File path not found'}`);
    }

    return data.result.file_path;
  }

  /**
   * Stream the file content directly from Telegram CDN
   */
  async fetchFileStream(filePath: string, rangeHeader?: string | null): Promise<Response> {
    const headers: Record<string, string> = {};
    if (rangeHeader) {
      headers['Range'] = rangeHeader;
    }

    const fileUrl = `${this.fileBaseUrl}/${filePath}`;
    const response = await fetch(fileUrl, {
      method: 'GET',
      headers
    });

    return response;
  }

  /**
   * Delete a message from the Telegram channel (for media deletion cleanup)
   */
  async deleteMessage(messageId: number): Promise<boolean> {
    try {
      const response = await fetch(`${this.baseUrl}/deleteMessage`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          chat_id: this.chatId,
          message_id: messageId
        })
      });
      const data = await response.json() as any;
      return !!data.ok;
    } catch {
      return false;
    }
  }

  /**
   * Send a JSON document (e.g. disaster recovery snapshot) to the channel
   */
  async sendJsonDocument(jsonString: string, filename: string, caption: string): Promise<TelegramUploadResult> {
    const blob = new Blob([jsonString], { type: 'application/json' });
    return this.uploadDocument(blob, filename, caption);
  }
}
