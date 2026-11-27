package com.mycloudvault.app;

import android.content.ContentResolver;
import android.content.Context;
import android.content.SharedPreferences;
import android.database.Cursor;
import android.graphics.Bitmap;
import android.graphics.BitmapFactory;
import android.media.MediaMetadataRetriever;
import android.net.Uri;
import android.os.Build;
import android.provider.MediaStore;
import android.util.Base64;
import androidx.work.Constraints;
import androidx.work.ExistingPeriodicWorkPolicy;
import androidx.work.ExistingWorkPolicy;
import androidx.work.NetworkType;
import androidx.work.OneTimeWorkRequest;
import androidx.work.PeriodicWorkRequest;
import androidx.work.WorkManager;

import com.getcapacitor.JSArray;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;

import org.json.JSONArray;
import org.json.JSONObject;

import java.io.ByteArrayOutputStream;
import java.io.InputStream;
import java.util.HashMap;
import java.util.Map;
import java.util.concurrent.TimeUnit;

import okhttp3.MediaType;
import okhttp3.OkHttpClient;
import okhttp3.Request;
import okhttp3.RequestBody;
import okhttp3.Response;

@CapacitorPlugin(name = "NativeSync")
public class NativeSyncPlugin extends Plugin {

    private static final String PREFS_NAME = "cloudvault_native_sync";
    public static final String PERIODIC_WORK_TAG = "CloudVaultPeriodicSync";
    public static final String IMMEDIATE_WORK_TAG = "CloudVaultImmediateSync";

    @PluginMethod
    public void scheduleSync(PluginCall call) {
        Context context = getContext();
        int intervalMinutes = call.getInt("intervalMinutes", 15);
        boolean wifiOnly = call.getBoolean("wifiOnly", true);
        boolean chargingOnly = call.getBoolean("chargingOnly", false);
        JSArray watchedFolders = call.getArray("watchedFolders", new JSArray());
        String targetAlbumName = call.getString("targetAlbumName", "Camera Roll");
        String apiBaseUrl = call.getString("apiBaseUrl", "");
        String authToken = call.getString("authToken", "");
        String uploadedBy = call.getString("uploadedBy", "Malachi");

        // Persist preferences for background worker
        SharedPreferences prefs = context.getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE);
        prefs.edit()
                .putBoolean("syncEnabled", true)
                .putBoolean("wifiOnly", wifiOnly)
                .putBoolean("chargingOnly", chargingOnly)
                .putString("watchedFolders", watchedFolders.toString())
                .putString("targetAlbumName", targetAlbumName)
                .putString("apiBaseUrl", apiBaseUrl)
                .putString("authToken", authToken)
                .putString("uploadedBy", uploadedBy)
                .apply();

        // WorkManager Constraints
        Constraints.Builder constraints = new Constraints.Builder()
                .setRequiredNetworkType(wifiOnly ? NetworkType.UNMETERED : NetworkType.CONNECTED);

        if (chargingOnly) {
            constraints.setRequiresCharging(true);
        }

        // Periodic Work Request (15 mins minimum in Android)
        PeriodicWorkRequest syncWork = new PeriodicWorkRequest.Builder(
                BackgroundSyncWorker.class,
                Math.max(15, intervalMinutes),
                TimeUnit.MINUTES
        )
        .setConstraints(constraints.build())
        .build();

        WorkManager.getInstance(context).enqueueUniquePeriodicWork(
                PERIODIC_WORK_TAG,
                ExistingPeriodicWorkPolicy.UPDATE,
                syncWork
        );

        JSObject ret = new JSObject();
        ret.put("success", true);
        call.resolve(ret);
    }

    @PluginMethod
    public void cancelSync(PluginCall call) {
        Context context = getContext();
        SharedPreferences prefs = context.getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE);
        prefs.edit().putBoolean("syncEnabled", false).apply();

        WorkManager.getInstance(context).cancelUniqueWork(PERIODIC_WORK_TAG);

        JSObject ret = new JSObject();
        ret.put("success", true);
        call.resolve(ret);
    }

    @PluginMethod
    public void pauseSync(PluginCall call) {
        Context context = getContext();
        SharedPreferences prefs = context.getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE);
        prefs.edit().putBoolean("sync_paused", true).apply();

        try {
            WorkManager.getInstance(context).cancelUniqueWork(IMMEDIATE_WORK_TAG);
            WorkManager.getInstance(context).cancelUniqueWork(PERIODIC_WORK_TAG);
        } catch (Exception ignored) {}

        SyncForegroundService.clearNotification(context);

        try {
            JSONObject live = new JSONObject();
            live.put("isSyncing", false);
            live.put("isPaused", true);
            live.put("lastSyncedAt", prefs.getLong("last_synced_at", 0));
            live.put("statusText", "Paused — Tap Resume to continue backup");
            live.put("currentFileName", "");
            live.put("currentIndex", 0);
            live.put("totalFiles", 0);
            live.put("bytesUploaded", 0);
            live.put("totalBytes", 0);
            live.put("percent", 0);
            live.put("updatedAt", System.currentTimeMillis());
            prefs.edit().putString("liveSyncProgress", live.toString()).apply();
        } catch (Exception ignored) {}

        JSObject event = new JSObject();
        event.put("paused", true);
        notifyListeners("syncStateChanged", event);

        JSObject ret = new JSObject();
        ret.put("success", true);
        ret.put("paused", true);
        call.resolve(ret);
    }

    @PluginMethod
    public void resumeSync(PluginCall call) {
        Context context = getContext();
        SharedPreferences prefs = context.getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE);
        prefs.edit().putBoolean("sync_paused", false).apply();

        // Enqueue immediate OneTimeWorkRequest
        OneTimeWorkRequest oneTimeSync = new OneTimeWorkRequest.Builder(BackgroundSyncWorker.class)
                .build();
        WorkManager.getInstance(context).enqueueUniqueWork(
                IMMEDIATE_WORK_TAG,
                ExistingWorkPolicy.REPLACE,
                oneTimeSync
        );

        // Restore periodic work if enabled
        if (prefs.getBoolean("syncEnabled", true)) {
            boolean wifiOnly = prefs.getBoolean("wifiOnly", true);
            boolean chargingOnly = prefs.getBoolean("chargingOnly", false);

            Constraints.Builder constraints = new Constraints.Builder()
                    .setRequiredNetworkType(wifiOnly ? NetworkType.UNMETERED : NetworkType.CONNECTED);
            if (chargingOnly) {
                constraints.setRequiresCharging(true);
            }

            PeriodicWorkRequest syncWork = new PeriodicWorkRequest.Builder(
                    BackgroundSyncWorker.class,
                    15,
                    TimeUnit.MINUTES
            )
            .setConstraints(constraints.build())
            .build();

            WorkManager.getInstance(context).enqueueUniquePeriodicWork(
                    PERIODIC_WORK_TAG,
                    ExistingPeriodicWorkPolicy.KEEP,
                    syncWork
            );
        }

        JSObject event = new JSObject();
        event.put("paused", false);
        notifyListeners("syncStateChanged", event);

        JSObject ret = new JSObject();
        ret.put("success", true);
        ret.put("paused", false);
        call.resolve(ret);
    }

    @PluginMethod
    public void stopSync(PluginCall call) {
        pauseSync(call);
    }

    @PluginMethod
    public void getSyncStatus(PluginCall call) {
        Context context = getContext();
        SharedPreferences prefs = context.getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE);
        long lastSyncedAt = prefs.getLong("last_synced_at", 0);
        String lastSyncedAtIso = prefs.getString("last_synced_at_iso", "");
        boolean syncEnabled = prefs.getBoolean("syncEnabled", false);
        boolean isPaused = prefs.getBoolean("sync_paused", false);

        JSObject ret = new JSObject();
        ret.put("lastSyncedAt", lastSyncedAt);
        ret.put("lastSyncedAtIso", lastSyncedAtIso);
        ret.put("syncEnabled", syncEnabled);
        ret.put("isPaused", isPaused);
        call.resolve(ret);
    }

    @PluginMethod
    public void triggerImmediateSync(PluginCall call) {
        Context context = getContext();
        SharedPreferences prefs = context.getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE);
        prefs.edit().putBoolean("sync_paused", false).apply();

        OneTimeWorkRequest oneTimeSync = new OneTimeWorkRequest.Builder(BackgroundSyncWorker.class)
                .build();

        WorkManager.getInstance(context).enqueueUniqueWork(
                IMMEDIATE_WORK_TAG,
                ExistingWorkPolicy.REPLACE,
                oneTimeSync
        );

        JSObject ret = new JSObject();
        ret.put("success", true);
        call.resolve(ret);
    }

    @PluginMethod
    public void getSyncLogs(PluginCall call) {
        Context context = getContext();
        SharedPreferences prefs = context.getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE);
        String logsJson = prefs.getString("syncLogs", "[]");

        try {
            JSONArray arr = new JSONArray(logsJson);
            JSArray jsArray = new JSArray();
            for (int i = 0; i < arr.length(); i++) {
                jsArray.put(arr.getJSONObject(i));
            }
            JSObject ret = new JSObject();
            ret.put("logs", jsArray);
            call.resolve(ret);
        } catch (Exception e) {
            JSObject ret = new JSObject();
            ret.put("logs", new JSArray());
            call.resolve(ret);
        }
    }

    @PluginMethod
    public void getLiveSyncProgress(PluginCall call) {
        Context context = getContext();
        SharedPreferences prefs = context.getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE);
        String liveJson = prefs.getString("liveSyncProgress", null);
        long lastSyncedAt = prefs.getLong("last_synced_at", 0);
        boolean isPaused = prefs.getBoolean("sync_paused", false);

        JSObject ret = new JSObject();
        if (liveJson != null) {
            try {
                JSONObject obj = new JSONObject(liveJson);
                boolean isSyncing = obj.optBoolean("isSyncing", obj.optBoolean("active", false));
                ret.put("isSyncing", isSyncing);
                ret.put("isPaused", obj.optBoolean("isPaused", isPaused));
                ret.put("lastSyncedAt", obj.optLong("lastSyncedAt", lastSyncedAt));
                ret.put("statusText", obj.optString("statusText", isSyncing ? "Syncing..." : (isPaused ? "Paused — Tap Resume to continue backup" : "Idle — All local camera-roll files up to date")));
                ret.put("currentFileName", obj.optString("currentFileName", obj.optString("fileName", "")));
                ret.put("currentIndex", obj.optInt("currentIndex", obj.optInt("current", 0)));
                ret.put("totalFiles", obj.optInt("totalFiles", obj.optInt("total", 0)));
                ret.put("bytesUploaded", obj.optLong("bytesUploaded", obj.optLong("progressBytes", 0)));
                ret.put("totalBytes", obj.optLong("totalBytes", 0));
                ret.put("percent", obj.optInt("percent", 0));
                ret.put("updatedAt", obj.optLong("updatedAt", 0));
            } catch (Exception ignored) {
                ret.put("isSyncing", false);
                ret.put("isPaused", isPaused);
                ret.put("lastSyncedAt", lastSyncedAt);
                ret.put("statusText", isPaused ? "Paused — Tap Resume to continue backup" : "Idle — All local camera-roll files up to date");
                ret.put("currentFileName", "");
                ret.put("currentIndex", 0);
                ret.put("totalFiles", 0);
                ret.put("bytesUploaded", 0);
                ret.put("totalBytes", 0);
                ret.put("percent", 0);
            }
        } else {
            ret.put("isSyncing", false);
            ret.put("isPaused", isPaused);
            ret.put("lastSyncedAt", lastSyncedAt);
            ret.put("statusText", isPaused ? "Paused — Tap Resume to continue backup" : "Idle — All local camera-roll files up to date");
            ret.put("currentFileName", "");
            ret.put("currentIndex", 0);
            ret.put("totalFiles", 0);
            ret.put("bytesUploaded", 0);
            ret.put("totalBytes", 0);
            ret.put("percent", 0);
        }
        call.resolve(ret);
    }

    @PluginMethod
    public void backfillLocalMetadata(PluginCall call) {
        new Thread(() -> {
            Context context = getContext();
            SharedPreferences prefs = context.getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE);
            String apiBaseUrl = prefs.getString("apiBaseUrl", "");
            String authToken = prefs.getString("authToken", "");

            if (apiBaseUrl.isEmpty()) {
                call.reject("API Base URL not configured");
                return;
            }
            if (apiBaseUrl.endsWith("/")) {
                apiBaseUrl = apiBaseUrl.substring(0, apiBaseUrl.length() - 1);
            }

            OkHttpClient client = new OkHttpClient.Builder()
                    .connectTimeout(30, TimeUnit.SECONDS)
                    .readTimeout(60, TimeUnit.SECONDS)
                    .build();

            try {
                // 1. Fetch missing metadata list from backend
                Request missingReq = new Request.Builder()
                        .url(apiBaseUrl + "/api/media/missing-metadata")
                        .header("Authorization", "Bearer " + authToken)
                        .get()
                        .build();

                JSONArray items = new JSONArray();
                try (Response resp = client.newCall(missingReq).execute()) {
                    if (resp.isSuccessful() && resp.body() != null) {
                        JSONObject body = new JSONObject(resp.body().string());
                        items = body.optJSONArray("items");
                    }
                }

                if (items == null || items.length() == 0) {
                    JSObject res = new JSObject();
                    res.put("success", true);
                    res.put("repairedCount", 0);
                    res.put("message", "No media files require metadata repair.");
                    call.resolve(res);
                    return;
                }

                // 2. Index local MediaStore files by filename + size
                Map<String, LocalMediaInfo> localMap = new HashMap<>();
                ContentResolver cr = context.getContentResolver();
                Uri[] uris = new Uri[] {
                        MediaStore.Images.Media.EXTERNAL_CONTENT_URI,
                        MediaStore.Video.Media.EXTERNAL_CONTENT_URI
                };
                String[] projection = new String[] {
                        MediaStore.MediaColumns._ID,
                        MediaStore.MediaColumns.DISPLAY_NAME,
                        MediaStore.MediaColumns.SIZE,
                        MediaStore.MediaColumns.MIME_TYPE,
                        Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q ? MediaStore.MediaColumns.BUCKET_DISPLAY_NAME : MediaStore.MediaColumns.DATA
                };

                for (Uri uri : uris) {
                    try (Cursor cursor = cr.query(uri, projection, null, null, null)) {
                        if (cursor == null) continue;
                        int idCol = cursor.getColumnIndexOrThrow(MediaStore.MediaColumns._ID);
                        int nameCol = cursor.getColumnIndexOrThrow(MediaStore.MediaColumns.DISPLAY_NAME);
                        int sizeCol = cursor.getColumnIndexOrThrow(MediaStore.MediaColumns.SIZE);
                        int mimeCol = cursor.getColumnIndexOrThrow(MediaStore.MediaColumns.MIME_TYPE);
                        int bucketCol = Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q
                                ? cursor.getColumnIndex(MediaStore.MediaColumns.BUCKET_DISPLAY_NAME)
                                : -1;

                        while (cursor.moveToNext()) {
                            long id = cursor.getLong(idCol);
                            String name = cursor.getString(nameCol);
                            long size = cursor.getLong(sizeCol);
                            String mime = cursor.getString(mimeCol);
                            String bucket = "Camera";
                            if (bucketCol != -1 && !cursor.isNull(bucketCol)) {
                                String val = cursor.getString(bucketCol);
                                if (val != null && !val.trim().isEmpty()) {
                                    bucket = val.trim();
                                }
                            }
                            if (name != null) {
                                String key = name + "_" + size;
                                localMap.put(key, new LocalMediaInfo(Uri.withAppendedPath(uri, String.valueOf(id)), mime, bucket));
                            }
                        }
                    } catch (Exception ignored) {}
                }

                int repairedCount = 0;
                int totalMissing = items.length();

                for (int i = 0; i < totalMissing; i++) {
                    JSONObject item = items.getJSONObject(i);
                    String mediaId = item.getString("id");
                    String fileName = item.getString("file_name");
                    long fileSize = item.optLong("file_size", 0);
                    boolean needsThumb = item.optBoolean("needs_thumbnail", false);
                    boolean needsAlbum = item.optBoolean("needs_album", false);

                    String key = fileName + "_" + fileSize;
                    LocalMediaInfo local = localMap.get(key);

                    if (local != null) {
                        JSONObject patchBody = new JSONObject();
                        patchBody.put("id", mediaId);

                        if (needsThumb) {
                            String thumbB64 = generateThumbnail(context, local.uri, local.mime);
                            if (thumbB64 != null) {
                                patchBody.put("thumbnail_base64", thumbB64);
                            }
                        }

                        if (needsAlbum && local.bucket != null) {
                            patchBody.put("folder_name", local.bucket);
                        }

                        Request patchReq = new Request.Builder()
                                .url(apiBaseUrl + "/api/media/patch-metadata")
                                .header("Authorization", "Bearer " + authToken)
                                .post(RequestBody.create(patchBody.toString(), MediaType.parse("application/json")))
                                .build();

                        try (Response patchResp = client.newCall(patchReq).execute()) {
                            if (patchResp.isSuccessful()) {
                                repairedCount++;
                            }
                        }
                    }

                    // Emit progress event to UI
                    JSObject progressData = new JSObject();
                    progressData.put("current", i + 1);
                    progressData.put("total", totalMissing);
                    progressData.put("repaired", repairedCount);
                    progressData.put("fileName", fileName);
                    notifyListeners("backfillProgress", progressData);
                }

                JSObject res = new JSObject();
                res.put("success", true);
                res.put("repairedCount", repairedCount);
                res.put("totalChecked", totalMissing);
                call.resolve(res);

            } catch (Exception e) {
                call.reject("Failed backfill: " + e.getMessage(), e);
            }
        }).start();
    }

    private static class LocalMediaInfo {
        final Uri uri;
        final String mime;
        final String bucket;
        LocalMediaInfo(Uri uri, String mime, String bucket) {
            this.uri = uri;
            this.mime = mime;
            this.bucket = bucket;
        }
    }

    private String generateThumbnail(Context context, Uri uri, String mimeType) {
        Bitmap bitmap = null;
        try {
            if (mimeType != null && mimeType.startsWith("video/")) {
                MediaMetadataRetriever retriever = new MediaMetadataRetriever();
                retriever.setDataSource(context, uri);
                bitmap = retriever.getFrameAtTime(1000000);
                if (bitmap == null) bitmap = retriever.getFrameAtTime(100000);
                if (bitmap == null) bitmap = retriever.getFrameAtTime();
                retriever.release();
            } else {
                BitmapFactory.Options bounds = new BitmapFactory.Options();
                bounds.inJustDecodeBounds = true;
                try (InputStream is = context.getContentResolver().openInputStream(uri)) {
                    if (is != null) BitmapFactory.decodeStream(is, null, bounds);
                }
                int sample = 1;
                while ((bounds.outWidth / sample) >= 200 || (bounds.outHeight / sample) >= 200) {
                    sample *= 2;
                }
                BitmapFactory.Options opts = new BitmapFactory.Options();
                opts.inSampleSize = Math.max(1, sample);
                try (InputStream is = context.getContentResolver().openInputStream(uri)) {
                    if (is != null) bitmap = BitmapFactory.decodeStream(is, null, opts);
                }
            }

            if (bitmap != null) {
                int width = bitmap.getWidth();
                int height = bitmap.getHeight();
                if (width > 200) {
                    int scaledH = Math.max(1, Math.round((float) height * 200 / width));
                    Bitmap scaled = Bitmap.createScaledBitmap(bitmap, 200, scaledH, true);
                    if (scaled != bitmap) {
                        bitmap.recycle();
                        bitmap = scaled;
                    }
                }
                ByteArrayOutputStream stream = new ByteArrayOutputStream();
                bitmap.compress(Bitmap.CompressFormat.JPEG, 60, stream);
                byte[] bytes = stream.toByteArray();
                bitmap.recycle();
                return "data:image/jpeg;base64," + Base64.encodeToString(bytes, Base64.NO_WRAP);
            }
        } catch (Exception ignored) {
            if (bitmap != null) bitmap.recycle();
        }
        return null;
    }
}
