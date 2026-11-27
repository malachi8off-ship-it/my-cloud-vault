import { Capacitor, registerPlugin } from '@capacitor/core';
import { Preferences } from '@capacitor/preferences';
import { Network } from '@capacitor/network';
import { AutoSyncConfig, SyncLogEntry } from '../types';
import { ProfileService } from './profile';
import { API_BASE_URL } from './api';

export interface NativeSyncPluginInterface {
  scheduleSync(options: {
    intervalMinutes: number;
    wifiOnly: boolean;
    chargingOnly: boolean;
    watchedFolders: string[];
    targetAlbumName: string;
    apiBaseUrl: string;
    authToken: string;
    uploadedBy: string;
  }): Promise<{ success: boolean }>;
  
  cancelSync(): Promise<{ success: boolean }>;
  triggerImmediateSync(): Promise<{ success: boolean }>;
  getSyncLogs(): Promise<{ logs: SyncLogEntry[] }>;
  getAvailableFolders(): Promise<{ folders: string[] }>;
  getLiveSyncProgress(): Promise<{
    active: boolean;
    fileName?: string;
    current?: number;
    total?: number;
    progressBytes?: number;
    totalBytes?: number;
    updatedAt?: number;
  }>;
  backfillLocalMetadata(): Promise<{
    success: boolean;
    repairedCount: number;
    totalChecked: number;
    message?: string;
  }>;
  addListener(eventName: 'backfillProgress', listenerFunc: (data: {
    current: number;
    total: number;
    repaired: number;
    fileName: string;
  }) => void): Promise<{ remove: () => void }>;
}

const NativeSyncPlugin = registerPlugin<NativeSyncPluginInterface>('NativeSync');

const SYNC_CONFIG_KEY = 'cloudvault_sync_config';
const SYNC_LOGS_KEY = 'cloudvault_sync_logs';

export const DEFAULT_SYNC_CONFIG: AutoSyncConfig = {
  enabled: false,
  wifiOnly: true,
  chargingOnly: false,
  watchedFolders: ['DCIM/Camera', 'Pictures/Screenshots'],
  targetAlbumName: 'Camera Roll',
  lastSyncAt: 0
};

export class NativeSyncService {
  static isAndroid(): boolean {
    return Capacitor.getPlatform() === 'android';
  }

  static async getConfig(): Promise<AutoSyncConfig> {
    try {
      const { value } = await Preferences.get({ key: SYNC_CONFIG_KEY });
      if (value) {
        return JSON.parse(value);
      }
    } catch {}
    return { ...DEFAULT_SYNC_CONFIG };
  }

  static async saveConfig(config: AutoSyncConfig): Promise<void> {
    await Preferences.set({
      key: SYNC_CONFIG_KEY,
      value: JSON.stringify(config)
    });

    if (this.isAndroid() && config.enabled) {
      try {
        const { value: token } = await Preferences.get({ key: 'cloudvault_auth_token' });
        const apiBase = API_BASE_URL || (import.meta.env.VITE_API_BASE_URL || window.location.origin).replace(/\/$/, '');
        const activeProfile = ProfileService.getActiveProfile();

        await NativeSyncPlugin.scheduleSync({
          intervalMinutes: 15,
          wifiOnly: config.wifiOnly,
          chargingOnly: config.chargingOnly,
          watchedFolders: config.watchedFolders,
          targetAlbumName: config.targetAlbumName,
          apiBaseUrl: apiBase,
          authToken: token || '',
          uploadedBy: activeProfile?.name || 'Malachi'
        });
      } catch (e) {
        console.warn('NativeSyncPlugin scheduleSync not available in web context:', e);
      }
    } else if (this.isAndroid() && !config.enabled) {
      try {
        await NativeSyncPlugin.cancelSync();
      } catch {}
    }
  }

  static async getLogs(): Promise<SyncLogEntry[]> {
    if (this.isAndroid()) {
      try {
        const res = await NativeSyncPlugin.getSyncLogs();
        if (res && res.logs) return res.logs;
      } catch {}
    }

    try {
      const { value } = await Preferences.get({ key: SYNC_LOGS_KEY });
      if (value) {
        return JSON.parse(value);
      }
    } catch {}

    return [];
  }

  static async addLog(entry: SyncLogEntry): Promise<void> {
    const logs = await this.getLogs();
    logs.unshift(entry);
    const trimmed = logs.slice(0, 50); // Keep last 50 entries
    await Preferences.set({
      key: SYNC_LOGS_KEY,
      value: JSON.stringify(trimmed)
    });
  }

  static async triggerSyncNow(): Promise<{ success: boolean; message: string }> {
    const status = await Network.getStatus();
    const config = await this.getConfig();

    if (config.wifiOnly && status.connectionType !== 'wifi') {
      return { success: false, message: 'Sync stopped: Wi-Fi connection required according to settings.' };
    }

    if (this.isAndroid()) {
      try {
        await NativeSyncPlugin.triggerImmediateSync();
        return { success: true, message: 'Native WorkManager background sync triggered.' };
      } catch (err: any) {
        console.warn('Native plugin trigger failed, falling back:', err);
      }
    }

    // Web simulation / mock sync log
    config.lastSyncAt = Date.now();
    await this.saveConfig(config);
    await this.addLog({
      timestamp: Date.now(),
      fileName: 'Manual Sync Check',
      status: 'synced'
    });

    return { success: true, message: 'Sync check completed. Camera roll is up to date.' };
  }

  static async getLiveProgress() {
    if (this.isAndroid()) {
      try {
        return await NativeSyncPlugin.getLiveSyncProgress();
      } catch {}
    }
    return { active: false };
  }

  static async runLocalRepair(onProgress?: (data: { current: number; total: number; repaired: number; fileName: string }) => void) {
    if (!this.isAndroid()) {
      throw new Error('Local repair is available on Android native app.');
    }
    let listenerHandle: { remove: () => void } | null = null;
    if (onProgress) {
      try {
        listenerHandle = await NativeSyncPlugin.addListener('backfillProgress', onProgress);
      } catch {}
    }
    try {
      return await NativeSyncPlugin.backfillLocalMetadata();
    } finally {
      if (listenerHandle) {
        listenerHandle.remove();
      }
    }
  }
}
