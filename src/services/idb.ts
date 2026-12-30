import { openDB, DBSchema, IDBPDatabase } from 'idb';
import { StoredChunkMeta } from '../types';

interface VaultDB extends DBSchema {
  upload_chunks: {
    key: string; // `${fingerprint}_${chunk_index}`
    value: {
      key: string;
      fingerprint: string;
      chunk_index: number;
      telegram_file_id: string;
      telegram_message_id: number;
      chunk_size: number;
      saved_at: number;
    };
    indexes: { 'by-fingerprint': string };
  };
  download_chunks: {
    key: string; // `${mediaId}_${chunk_index}`
    value: {
      key: string;
      mediaId: string;
      chunk_index: number;
      data: ArrayBuffer;
      chunk_size: number;
      saved_at: number;
    };
    indexes: { 'by-media': string };
  };
  offline_cache: {
    key: string;
    value: any;
  };
}

const DB_NAME = 'cloudvault_offline_db';
const DB_VERSION = 1;

let dbPromise: Promise<IDBPDatabase<VaultDB>> | null = null;

function getDb(): Promise<IDBPDatabase<VaultDB>> {
  if (!dbPromise) {
    dbPromise = openDB<VaultDB>(DB_NAME, DB_VERSION, {
      upgrade(db) {
        // Store for resumable upload chunks
        const uploadStore = db.createObjectStore('upload_chunks', { keyPath: 'key' });
        uploadStore.createIndex('by-fingerprint', 'fingerprint');

        // Store for resumable download chunks (when zero-RAM streaming is unavailable)
        const downloadStore = db.createObjectStore('download_chunks', { keyPath: 'key' });
        downloadStore.createIndex('by-media', 'mediaId');

        // Generic cache
        db.createObjectStore('offline_cache');
      }
    });
  }
  return dbPromise;
}

export class IdbService {
  /**
   * Save a completed upload chunk metadata
   */
  static async saveUploadChunk(fingerprint: string, chunk: StoredChunkMeta): Promise<void> {
    const db = await getDb();
    const key = `${fingerprint}_${chunk.chunk_index}`;
    await db.put('upload_chunks', {
      key,
      fingerprint,
      chunk_index: chunk.chunk_index,
      telegram_file_id: chunk.telegram_file_id,
      telegram_message_id: chunk.telegram_message_id,
      chunk_size: chunk.chunk_size,
      saved_at: Date.now()
    });
  }

  /**
   * Get all completed upload chunks for a file fingerprint
   */
  static async getUploadChunks(fingerprint: string): Promise<StoredChunkMeta[]> {
    const db = await getDb();
    const records = await db.getAllFromIndex('upload_chunks', 'by-fingerprint', fingerprint);
    return records
      .sort((a, b) => a.chunk_index - b.chunk_index)
      .map(r => ({
        chunk_index: r.chunk_index,
        telegram_file_id: r.telegram_file_id,
        telegram_message_id: r.telegram_message_id,
        chunk_size: r.chunk_size
      }));
  }

  /**
   * Clear upload chunks for a completed or cancelled file
   */
  static async clearUploadChunks(fingerprint: string): Promise<void> {
    const db = await getDb();
    const records = await db.getAllFromIndex('upload_chunks', 'by-fingerprint', fingerprint);
    const tx = db.transaction('upload_chunks', 'readwrite');
    for (const r of records) {
      await tx.store.delete(r.key);
    }
    await tx.done;
  }

  /**
   * Clear all persisted upload chunks across all files
   */
  static async clearAllUploadChunks(): Promise<void> {
    const db = await getDb();
    await db.clear('upload_chunks');
  }

  /**
   * Save a downloaded chunk buffer
   */
  static async saveDownloadChunk(mediaId: string, chunk_index: number, data: ArrayBuffer): Promise<void> {
    const db = await getDb();
    const key = `${mediaId}_${chunk_index}`;
    await db.put('download_chunks', {
      key,
      mediaId,
      chunk_index,
      data,
      chunk_size: data.byteLength,
      saved_at: Date.now()
    });
  }

  /**
   * Get all completed download chunks for a mediaId
   */
  static async getDownloadChunks(mediaId: string): Promise<{ chunk_index: number; data: ArrayBuffer }[]> {
    const db = await getDb();
    const records = await db.getAllFromIndex('download_chunks', 'by-media', mediaId);
    return records
      .sort((a, b) => a.chunk_index - b.chunk_index)
      .map(r => ({
        chunk_index: r.chunk_index,
        data: r.data
      }));
  }

  /**
   * Clear download chunks after file is assembled and saved
   */
  static async clearDownloadChunks(mediaId: string): Promise<void> {
    const db = await getDb();
    const records = await db.getAllFromIndex('download_chunks', 'by-media', mediaId);
    const tx = db.transaction('download_chunks', 'readwrite');
    for (const r of records) {
      await tx.store.delete(r.key);
    }
    await tx.done;
  }
}
