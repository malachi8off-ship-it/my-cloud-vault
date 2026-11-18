package com.mycloudvault.app;

import android.content.BroadcastReceiver;
import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import androidx.work.Constraints;
import androidx.work.ExistingPeriodicWorkPolicy;
import androidx.work.NetworkType;
import androidx.work.PeriodicWorkRequest;
import androidx.work.WorkManager;

import java.util.concurrent.TimeUnit;

public class BootReceiver extends BroadcastReceiver {
    @Override
    public void onReceive(Context context, Intent intent) {
        if (Intent.ACTION_BOOT_COMPLETED.equals(intent.getAction()) ||
            Intent.ACTION_MY_PACKAGE_REPLACED.equals(intent.getAction())) {

            SharedPreferences prefs = context.getSharedPreferences("cloudvault_native_sync", Context.MODE_PRIVATE);
            boolean isEnabled = prefs.getBoolean("syncEnabled", false);

            if (isEnabled) {
                boolean wifiOnly = prefs.getBoolean("wifiOnly", true);
                boolean chargingOnly = prefs.getBoolean("chargingOnly", false);

                Constraints.Builder constraintsBuilder = new Constraints.Builder()
                        .setRequiredNetworkType(wifiOnly ? NetworkType.UNMETERED : NetworkType.CONNECTED);

                if (chargingOnly) {
                    constraintsBuilder.setRequiresCharging(true);
                }

                PeriodicWorkRequest syncWork = new PeriodicWorkRequest.Builder(
                        BackgroundSyncWorker.class,
                        15,
                        TimeUnit.MINUTES
                )
                .setConstraints(constraintsBuilder.build())
                .build();

                WorkManager.getInstance(context).enqueueUniquePeriodicWork(
                        "CloudVaultPeriodicSync",
                        ExistingPeriodicWorkPolicy.KEEP,
                        syncWork
                );
            }
        }
    }
}
