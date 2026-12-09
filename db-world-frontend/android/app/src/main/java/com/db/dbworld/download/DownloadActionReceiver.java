package com.db.dbworld.download;

import android.content.BroadcastReceiver;
import android.content.Context;
import android.content.Intent;

/** Explicit notification intents work without an Activity or an existing plugin instance. */
public final class DownloadActionReceiver extends BroadcastReceiver {
    @Override public void onReceive(Context context, Intent intent) {
        if (intent == null) return;
        if (Intent.ACTION_BOOT_COMPLETED.equals(intent.getAction())
                || Intent.ACTION_MY_PACKAGE_REPLACED.equals(intent.getAction())) {
            DownloadRecoveryJob.schedule(context);
            return;
        }
        if (!DownloadEngine.ACTION_NOTIF.equals(intent.getAction())) return;
        try {
            DownloadForegroundService.action(context, intent);
        } catch (RuntimeException e) {
            DownloadRecoveryJob.schedule(context);
            android.util.Log.w("DbWorldDownload", "Notification action deferred by Android", e);
        }
    }
}
