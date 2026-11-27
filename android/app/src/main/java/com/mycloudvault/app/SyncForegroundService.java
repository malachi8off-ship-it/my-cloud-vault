package com.mycloudvault.app;

import android.app.Notification;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.app.Service;
import android.content.Context;
import android.content.Intent;
import android.os.Build;
import android.os.IBinder;
import androidx.annotation.Nullable;
import androidx.core.app.NotificationCompat;

public class SyncForegroundService extends Service {
    public static final String CHANNEL_ID = "cloudvault_transfers";
    public static final int NOTIFICATION_ID = 40401;
    public static final String ACTION_PAUSE_SYNC = "com.mycloudvault.app.ACTION_PAUSE_SYNC";

    public static void updateProgress(Context context, String title, String text, int max, int progress) {
        try {
            NotificationManager manager = (NotificationManager) context.getSystemService(Context.NOTIFICATION_SERVICE);
            if (manager == null) return;

            // Intent for Pause Action
            Intent pauseIntent = new Intent(context, SyncReceiver.class);
            pauseIntent.setAction(ACTION_PAUSE_SYNC);
            int flags = PendingIntent.FLAG_UPDATE_CURRENT;
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.M) {
                flags |= PendingIntent.FLAG_IMMUTABLE;
            }
            PendingIntent pausePendingIntent = PendingIntent.getBroadcast(context, 101, pauseIntent, flags);

            NotificationCompat.Builder builder = new NotificationCompat.Builder(context, CHANNEL_ID)
                    .setContentTitle(title)
                    .setContentText(text)
                    .setSmallIcon(android.R.drawable.stat_sys_upload)
                    .setOngoing(true)
                    .setOnlyAlertOnce(true)
                    .setPriority(NotificationCompat.PRIORITY_LOW)
                    .addAction(android.R.drawable.ic_media_pause, "Pause", pausePendingIntent);

            if (max > 0) {
                builder.setProgress(max, Math.min(max, progress), false);
            } else {
                builder.setProgress(0, 0, true);
            }

            manager.notify(NOTIFICATION_ID, builder.build());
        } catch (Exception ignored) {}
    }

    public static void clearNotification(Context context) {
        try {
            NotificationManager manager = (NotificationManager) context.getSystemService(Context.NOTIFICATION_SERVICE);
            if (manager != null) {
                manager.cancel(NOTIFICATION_ID);
            }
        } catch (Exception ignored) {}
    }

    public static void showComplete(Context context, String title, String text) {
        try {
            NotificationManager manager = (NotificationManager) context.getSystemService(Context.NOTIFICATION_SERVICE);
            if (manager == null) return;

            NotificationCompat.Builder builder = new NotificationCompat.Builder(context, CHANNEL_ID)
                    .setContentTitle(title)
                    .setContentText(text)
                    .setSmallIcon(android.R.drawable.stat_sys_upload_done)
                    .setOngoing(false)
                    .setOnlyAlertOnce(true)
                    .setAutoCancel(true)
                    .setPriority(NotificationCompat.PRIORITY_LOW);

            manager.notify(NOTIFICATION_ID, builder.build());
        } catch (Exception ignored) {}
    }

    @Override
    public void onCreate() {
        super.onCreate();
        createNotificationChannel();
    }

    @Override
    public int onStartCommand(Intent intent, int flags, int startId) {
        String title = intent != null && intent.hasExtra("title") ? intent.getStringExtra("title") : "CloudVault Auto-Sync Active";
        String fileName = intent != null ? intent.getStringExtra("file_name") : null;
        String contentText = fileName != null ? "Syncing " + fileName : "Backing up camera roll...";
        int progress = intent != null ? intent.getIntExtra("progress", 0) : 0;
        int max = intent != null ? intent.getIntExtra("max", 0) : 0;

        Intent pauseIntent = new Intent(this, SyncReceiver.class);
        pauseIntent.setAction(ACTION_PAUSE_SYNC);
        int pFlags = PendingIntent.FLAG_UPDATE_CURRENT;
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.M) {
            pFlags |= PendingIntent.FLAG_IMMUTABLE;
        }
        PendingIntent pausePendingIntent = PendingIntent.getBroadcast(this, 101, pauseIntent, pFlags);

        NotificationCompat.Builder builder = new NotificationCompat.Builder(this, CHANNEL_ID)
                .setContentTitle(title)
                .setContentText(contentText)
                .setSmallIcon(android.R.drawable.stat_sys_upload)
                .setOngoing(true)
                .setOnlyAlertOnce(true)
                .setPriority(NotificationCompat.PRIORITY_LOW)
                .addAction(android.R.drawable.ic_media_pause, "Pause", pausePendingIntent);

        if (max > 0) {
            builder.setProgress(max, progress, false);
        }

        startForeground(NOTIFICATION_ID, builder.build());
        return START_NOT_STICKY;
    }

    private void createNotificationChannel() {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
            NotificationChannel channel = new NotificationChannel(
                    CHANNEL_ID,
                    "CloudVault Transfers & Sync",
                    NotificationManager.IMPORTANCE_LOW
            );
            channel.setDescription("Shows real-time progress for background sync and transfers");
            NotificationManager manager = getSystemService(NotificationManager.class);
            if (manager != null) {
                manager.createNotificationChannel(channel);
            }
        }
    }

    @Nullable
    @Override
    public IBinder onBind(Intent intent) {
        return null;
    }
}
