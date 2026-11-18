package com.mycloudvault.app;

import android.content.Context;
import android.content.SharedPreferences;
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

import java.util.concurrent.TimeUnit;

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
    public void triggerImmediateSync(PluginCall call) {
        Context context = getContext();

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
}
