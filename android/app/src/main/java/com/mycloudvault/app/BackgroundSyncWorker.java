package com.mycloudvault.app;

import android.content.ContentResolver;
import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import android.database.Cursor;
import android.net.Uri;
import android.os.Build;
import android.provider.MediaStore;
import androidx.annotation.NonNull;
import androidx.core.content.ContextCompat;
import androidx.work.Worker;
import androidx.work.WorkerParameters;

import org.json.JSONArray;
import org.json.JSONObject;

import java.io.ByteArrayOutputStream;
import java.io.InputStream;
import java.util.ArrayList;
import java.util.List;
import java.util.UUID;
import java.util.concurrent.TimeUnit;

import okhttp3.MediaType;
import okhttp3.MultipartBody;
import okhttp3.OkHttpClient;
import okhttp3.Request;
import okhttp3.RequestBody;
import okhttp3.Response;

public class BackgroundSyncWorker extends Worker {

    private static final int CHUNK_SIZE = 19 * 1024 * 1024; // 19 MB
    private final OkHttpClient client;

    public BackgroundSyncWorker(@NonNull Context context, @NonNull WorkerParameters workerParams) {
        super(context, workerParams);
        this.client = new OkHttpClient.Builder()
                .connectTimeout(60, TimeUnit.SECONDS)
                .readTimeout(120, TimeUnit.SECONDS)
                .writeTimeout(120, TimeUnit.SECONDS)
                .build();
    }

    @NonNull
    @Override
    public Result doWork() {
        Context context = getApplicationContext();
        SharedPreferences prefs = context.getSharedPreferences("cloudvault_native_sync", Context.MODE_PRIVATE);

        String apiBaseUrl = prefs.getString("apiBaseUrl", "");
        String authToken = prefs.getString("authToken", "");
        String targetAlbumName = prefs.getString("targetAlbumName", "Camera Roll");
        String watchedFoldersJson = prefs.getString("watchedFolders", "[\"DCIM/Camera\"]");
        String uploadedBy = prefs.getString("uploadedBy", "Malachi");

        if (apiBaseUrl.isEmpty()) {
            return Result.success();
        }

        // Clean apiBaseUrl trailing slash
        if (apiBaseUrl.endsWith("/")) {
            apiBaseUrl = apiBaseUrl.substring(0, apiBaseUrl.length() - 1);
        }

        List<String> watchedFolders = new ArrayList<>();
        try {
            JSONArray arr = new JSONArray(watchedFoldersJson);
            for (int i = 0; i < arr.length(); i++) {
                watchedFolders.add(arr.getString(i));
            }
        } catch (Exception ignored) {
            watchedFolders.add("DCIM/Camera");
        }

        // Start Foreground Notification while actively syncing
        Intent serviceIntent = new Intent(context, SyncForegroundService.class);
        serviceIntent.putExtra("file_name", "Camera Roll");
        try {
            ContextCompat.startForegroundService(context, serviceIntent);
        } catch (Exception ignored) {}

        try {
            scanAndSyncMediaStore(context, apiBaseUrl, authToken, watchedFolders, targetAlbumName, uploadedBy);
        } catch (Exception e) {
            e.printStackTrace();
        } finally {
            context.stopService(serviceIntent);
        }

        return Result.success();
    }

    private void scanAndSyncMediaStore(
            Context context,
            String apiBaseUrl,
            String authToken,
            List<String> watchedFolders,
            String targetAlbumName,
            String uploadedBy
    ) {
        ContentResolver cr = context.getContentResolver();

        // 1. Scan Images and Videos
        Uri[] uris = new Uri[] {
                MediaStore.Images.Media.EXTERNAL_CONTENT_URI,
                MediaStore.Video.Media.EXTERNAL_CONTENT_URI
        };

        String[] projection = new String[] {
                MediaStore.MediaColumns._ID,
                MediaStore.MediaColumns.DISPLAY_NAME,
                MediaStore.MediaColumns.SIZE,
                MediaStore.MediaColumns.MIME_TYPE,
                MediaStore.MediaColumns.DATE_MODIFIED,
                Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q ? MediaStore.MediaColumns.RELATIVE_PATH : MediaStore.MediaColumns.DATA
        };

        for (Uri uri : uris) {
            try (Cursor cursor = cr.query(uri, projection, null, null, MediaStore.MediaColumns.DATE_MODIFIED + " DESC")) {
                if (cursor == null) continue;

                int idCol = cursor.getColumnIndexOrThrow(MediaStore.MediaColumns._ID);
                int nameCol = cursor.getColumnIndexOrThrow(MediaStore.MediaColumns.DISPLAY_NAME);
                int sizeCol = cursor.getColumnIndexOrThrow(MediaStore.MediaColumns.SIZE);
                int mimeCol = cursor.getColumnIndexOrThrow(MediaStore.MediaColumns.MIME_TYPE);
                int dateCol = cursor.getColumnIndexOrThrow(MediaStore.MediaColumns.DATE_MODIFIED);
                int pathCol = Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q
                        ? cursor.getColumnIndexOrThrow(MediaStore.MediaColumns.RELATIVE_PATH)
                        : cursor.getColumnIndexOrThrow(MediaStore.MediaColumns.DATA);

                int processedCount = 0;
                while (cursor.moveToNext() && processedCount < 20) {
                    long id = cursor.getLong(idCol);
                    String fileName = cursor.getString(nameCol);
                    long fileSize = cursor.getLong(sizeCol);
                    String mimeType = cursor.getString(mimeCol);
                    long dateModified = cursor.getLong(dateCol) * 1000L;
                    String path = cursor.getString(pathCol);

                    if (fileName == null || fileSize <= 0) continue;

                    // Check if path matches watched folders
                    boolean isWatched = false;
                    for (String folder : watchedFolders) {
                        if (path != null && path.contains(folder)) {
                            isWatched = true;
                            break;
                        }
                    }

                    if (!isWatched && !watchedFolders.isEmpty()) continue;

                    Uri contentUri = Uri.withAppendedPath(uri, String.valueOf(id));
                    boolean synced = syncSingleMedia(context, contentUri, fileName, fileSize, mimeType, dateModified, apiBaseUrl, authToken, uploadedBy);
                    if (synced) {
                        processedCount++;
                    }
                }
            } catch (Exception e) {
                e.printStackTrace();
            }
        }
    }

    private boolean syncSingleMedia(
            Context context,
            Uri contentUri,
            String fileName,
            long fileSize,
            String mimeType,
            long dateModified,
            String apiBaseUrl,
            String authToken,
            String uploadedBy
    ) {
        try {
            // Step 1: Check duplicate
            JSONObject dupBody = new JSONObject();
            dupBody.put("file_name", fileName);
            dupBody.put("file_size", fileSize);

            Request dupReq = new Request.Builder()
                    .url(apiBaseUrl + "/api/media/check-duplicate")
                    .header("Authorization", "Bearer " + authToken)
                    .post(RequestBody.create(dupBody.toString(), MediaType.parse("application/json")))
                    .build();

            try (Response resp = client.newCall(dupReq).execute()) {
                if (resp.isSuccessful() && resp.body() != null) {
                    JSONObject resJson = new JSONObject(resp.body().string());
                    if (resJson.optBoolean("exists", false)) {
                        appendSyncLog(context, fileName, "duplicate_skipped", null);
                        return false;
                    }
                }
            }

            // Step 2: Split and upload 19 MB chunks
            int totalChunks = (int) Math.max(1, Math.ceil((double) fileSize / CHUNK_SIZE));
            JSONArray completedChunks = new JSONArray();

            try (InputStream is = context.getContentResolver().openInputStream(contentUri)) {
                if (is == null) return false;

                byte[] buffer = new byte[64 * 1024];
                for (int chunkIndex = 0; chunkIndex < totalChunks; chunkIndex++) {
                    ByteArrayOutputStream chunkStream = new ByteArrayOutputStream();
                    long chunkBytesRead = 0;
                    int bytesToRead;

                    while (chunkBytesRead < CHUNK_SIZE && (bytesToRead = is.read(buffer, 0, (int) Math.min(buffer.length, CHUNK_SIZE - chunkBytesRead))) != -1) {
                        chunkStream.write(buffer, 0, bytesToRead);
                        chunkBytesRead += bytesToRead;
                    }

                    byte[] chunkBytes = chunkStream.toByteArray();
                    if (chunkBytes.length == 0) break;

                    // Upload chunk
                    RequestBody filePart = RequestBody.create(chunkBytes, MediaType.parse("application/octet-stream"));
                    MultipartBody multipart = new MultipartBody.Builder()
                            .setType(MultipartBody.FORM)
                            .addFormDataPart("file", fileName + ".part" + chunkIndex, filePart)
                            .addFormDataPart("file_name", fileName)
                            .addFormDataPart("chunk_index", String.valueOf(chunkIndex))
                            .addFormDataPart("total_chunks", String.valueOf(totalChunks))
                            .build();

                    Request chunkReq = new Request.Builder()
                            .url(apiBaseUrl + "/api/media/chunk")
                            .header("Authorization", "Bearer " + authToken)
                            .post(multipart)
                            .build();

                    try (Response chunkResp = client.newCall(chunkReq).execute()) {
                        if (!chunkResp.isSuccessful() || chunkResp.body() == null) {
                            throw new Exception("Chunk " + chunkIndex + " failed: HTTP " + chunkResp.code());
                        }

                        JSONObject chunkJson = new JSONObject(chunkResp.body().string());
                        JSONObject item = new JSONObject();
                        item.put("chunk_index", chunkIndex);
                        item.put("telegram_file_id", chunkJson.getString("telegram_file_id"));
                        item.put("telegram_message_id", chunkJson.getInt("telegram_message_id"));
                        item.put("chunk_size", chunkJson.getInt("chunk_size"));
                        completedChunks.put(item);
                    }
                }
            }

            // Step 3: Complete media commit
            String mediaId = UUID.randomUUID().toString();
            JSONObject completeBody = new JSONObject();
            completeBody.put("id", mediaId);
            completeBody.put("file_name", fileName);
            completeBody.put("mime_type", mimeType != null ? mimeType : "application/octet-stream");
            completeBody.put("file_size", fileSize);
            completeBody.put("taken_at", dateModified);
            completeBody.put("chunks", completedChunks);
            completeBody.put("uploaded_by", uploadedBy != null ? uploadedBy : "Malachi");

            Request completeReq = new Request.Builder()
                    .url(apiBaseUrl + "/api/media/complete")
                    .header("Authorization", "Bearer " + authToken)
                    .header("X-Uploaded-By", uploadedBy != null ? uploadedBy : "Malachi")
                    .post(RequestBody.create(completeBody.toString(), MediaType.parse("application/json")))
                    .build();

            try (Response completeResp = client.newCall(completeReq).execute()) {
                if (completeResp.isSuccessful()) {
                    appendSyncLog(context, fileName, "synced", null);
                    return true;
                } else {
                    throw new Exception("Complete failed: " + completeResp.code());
                }
            }
        } catch (Exception e) {
            appendSyncLog(context, fileName, "failed", e.getMessage());
            return false;
        }
    }

    private void appendSyncLog(Context context, String fileName, String status, String error) {
        try {
            SharedPreferences prefs = context.getSharedPreferences("cloudvault_native_sync", Context.MODE_PRIVATE);
            String existingLogs = prefs.getString("syncLogs", "[]");
            JSONArray logs = new JSONArray(existingLogs);

            JSONObject entry = new JSONObject();
            entry.put("timestamp", System.currentTimeMillis());
            entry.put("fileName", fileName);
            entry.put("status", status);
            if (error != null) {
                entry.put("error", error);
            }

            // Prepend log
            JSONArray updated = new JSONArray();
            updated.put(entry);
            for (int i = 0; i < Math.min(logs.length(), 49); i++) {
                updated.put(logs.get(i));
            }

            prefs.edit().putString("syncLogs", updated.toString()).apply();
        } catch (Exception ignored) {}
    }
}
