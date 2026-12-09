package com.db.dbworld.download;

import android.app.job.JobInfo;
import android.app.job.JobParameters;
import android.app.job.JobScheduler;
import android.app.job.JobService;
import android.content.ComponentName;
import android.content.Context;
import android.os.Handler;
import android.os.Looper;

/** Reboot recovery uses scheduled work, never a dataSync foreground service from BOOT_COMPLETED. */
public final class DownloadRecoveryJob extends JobService {
    private static final int JOB_ID = 9407;
    private static final long RETRY_DELAY = 60_000L;
    private final Handler handler = new Handler(Looper.getMainLooper());
    private JobParameters parameters;
    private long startedAt;
    private final Runnable check = new Runnable() {
        @Override public void run() {
            if (parameters == null) return;
            DownloadEngine engine = DownloadEngine.get(DownloadRecoveryJob.this);
            if (DownloadForegroundService.isRunning()) {
                finish(false);
            } else if (android.os.SystemClock.elapsedRealtime() - startedAt >= 8 * 60_000L) {
                engine.interrupt("Scheduled recovery paused at Android's background work limit.");
                finish(true);
            } else if (!engine.isPolling()) {
                engine.interrupt("Waiting for network or battery conditions to allow recovery.");
                finish(engine.hasRecoverableWork());
            } else handler.postDelayed(this, 5_000L);
        }
    };

    static void schedule(Context context) {
        DownloadEngine engine = DownloadEngine.get(context);
        JobScheduler scheduler = context.getSystemService(JobScheduler.class);
        if (scheduler == null) return;
        if (!engine.hasRecoverableWork()) {
            scheduler.cancel(JOB_ID);
            return;
        }
        boolean wifiOnly = context.getSharedPreferences(DownloadEngine.PREFS, MODE_PRIVATE)
                .getBoolean("wifi_only", false);
        JobInfo.Builder builder = new JobInfo.Builder(JOB_ID, new ComponentName(context, DownloadRecoveryJob.class))
                .setRequiredNetworkType(wifiOnly ? JobInfo.NETWORK_TYPE_UNMETERED : JobInfo.NETWORK_TYPE_ANY)
                .setPersisted(true)
                .setMinimumLatency(RETRY_DELAY)
                .setBackoffCriteria(RETRY_DELAY, JobInfo.BACKOFF_POLICY_EXPONENTIAL);
        if (android.os.Build.VERSION.SDK_INT >= 26) {
            builder.setRequiresBatteryNotLow(true).setRequiresStorageNotLow(true);
        }
        if (scheduler.schedule(builder.build()) != JobScheduler.RESULT_SUCCESS) {
            android.util.Log.w("DbWorldDownload", "Android did not accept the download recovery job");
        }
    }

    @Override public boolean onStartJob(JobParameters params) {
        if (DownloadForegroundService.isRunning()) return false;
        DownloadEngine engine = DownloadEngine.get(this);
        if (!engine.hasRecoverableWork()) return false;
        parameters = params;
        startedAt = android.os.SystemClock.elapsedRealtime();
        engine.start();
        handler.postDelayed(check, 5_000L);
        return true;
    }

    @Override public boolean onStopJob(JobParameters params) {
        handler.removeCallbacks(check);
        parameters = null;
        if (!DownloadForegroundService.isRunning()) {
            DownloadEngine.get(this).interrupt("Android deferred recovery until network and battery conditions permit.");
        }
        return DownloadEngine.get(this).hasRecoverableWork();
    }

    private void finish(boolean retry) {
        JobParameters params = parameters;
        parameters = null;
        handler.removeCallbacks(check);
        if (params != null) jobFinished(params, retry);
    }

    @Override public void onDestroy() {
        handler.removeCallbacks(check);
        if (parameters != null && !DownloadForegroundService.isRunning()) {
            DownloadEngine.get(this).interrupt("Android stopped scheduled recovery.");
        }
        parameters = null;
        super.onDestroy();
    }
}
