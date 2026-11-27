package com.mycloudvault.app;

import android.content.BroadcastReceiver;
import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import androidx.work.WorkManager;

public class SyncReceiver extends BroadcastReceiver {
    @Override
    public void onReceive(Context context, Intent intent) {
        if (intent == null) return;
        String action = intent.getAction();

        if (SyncForegroundService.ACTION_PAUSE_SYNC.equals(action)) {
            // Set sync_paused = true
            SharedPreferences prefs = context.getSharedPreferences("cloudvault_native_sync", Context.MODE_PRIVATE);
            prefs.edit().putBoolean("sync_paused", true).apply();

            // Cancel any active WorkManager immediate/periodic sync runs
            try {
                WorkManager.getInstance(context).cancelUniqueWork(NativeSyncPlugin.IMMEDIATE_WORK_TAG);
                WorkManager.getInstance(context).cancelUniqueWork(NativeSyncPlugin.PERIODIC_WORK_TAG);
            } catch (Exception ignored) {}

            // Immediately clear the notification
            SyncForegroundService.clearNotification(context);

            // Update live progress to Paused
            try {
                org.json.JSONObject obj = new org.json.JSONObject();
                obj.put("isSyncing", false);
                obj.put("isPaused", true);
                obj.put("statusText", "Paused — Tap Resume to continue backup");
                obj.put("updatedAt", System.currentTimeMillis());
                prefs.edit().putString("liveSyncProgress", obj.toString()).apply();
            } catch (Exception ignored) {}
        }
    }
}
