package com.db.dbworld.download;

import android.annotation.SuppressLint;
import android.app.Notification;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.app.Service;
import android.content.Context;
import android.content.Intent;
import android.content.pm.ServiceInfo;
import android.net.wifi.WifiManager;
import android.os.Build;
import android.os.IBinder;
import android.os.PowerManager;

import androidx.annotation.Nullable;
import androidx.core.app.NotificationCompat;
import androidx.core.app.NotificationManagerCompat;
import androidx.core.app.ServiceCompat;

import com.db.dbworld.MainActivity;

/**
 * Owns active and queued transfers independently of the Activity. Sticky restarts recover the
 * durable queue where Android permits them; boot recovery runs through JobScheduler instead.
 * Timeouts save interrupted state and release resources without claiming completion.
 */
public class DownloadForegroundService extends Service {

    public static final String CHANNEL_ID = "dbworld_downloads_active";
    public static final String COMPLETED_CHANNEL = "dbworld_downloads_completed";
    public static final String FAILED_CHANNEL = "dbworld_downloads_failed";
    private static final int    NOTIF_ID   = 2999;
    private static final String LOCK_TAG   = "dbworld:downloads";

    public static final String EXTRA_ACTIVE_COUNT = "activeCount";

    private static volatile boolean running = false;
    private final android.os.Handler handler = new android.os.Handler(android.os.Looper.getMainLooper());
    private final Runnable budgetTimeout = this::handleTimeout;
    private boolean timeoutScheduled;
    private boolean interruptionReported;

    private PowerManager.WakeLock wakeLock;
    private WifiManager.WifiLock  wifiLock;

    public static boolean isRunning() { return running; }

    public static void start(Context context, int activeCount) {
        Intent intent = new Intent(context, DownloadForegroundService.class);
        intent.putExtra(EXTRA_ACTIVE_COUNT, activeCount);
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
            context.startForegroundService(intent);
        } else {
            context.startService(intent);
        }

    }

    static void action(Context context, Intent action) {
        Intent service = new Intent(context, DownloadForegroundService.class);
        service.putExtra("action", action.getStringExtra("action"));
        service.putExtra("gid", action.getStringExtra("gid"));
        if (Build.VERSION.SDK_INT >= 26) context.startForegroundService(service);
        else context.startService(service);
    }

    public static void stop(Context context) {
        context.stopService(new Intent(context, DownloadForegroundService.class));
    }

    /**
     * Updates the ongoing notification's item count without touching the service lifecycle, safe
     * to call from a background thread (the poller), unlike {@link #start} which would try to
     * bring the service to the foreground and can be blocked in the background on Android 12+.
     */
    @SuppressLint("MissingPermission") // POST_NOTIFICATIONS is declared + requested by the plugin
    public static void updateCount(Context context, int activeCount) {
        if (!running) return;
        try {
            ensureChannel(context);
            NotificationManagerCompat.from(context).notify(NOTIF_ID, buildNotification(context, activeCount));
        } catch (Exception ignored) {}
    }

    @Override
    public void onCreate() {
        super.onCreate();
        ensureChannel(this);
    }

    @Override
    public int onStartCommand(Intent intent, int flags, int startId) {
        int activeCount = intent != null ? intent.getIntExtra(EXTRA_ACTIVE_COUNT, 1) : 1;
        try {
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
                ServiceCompat.startForeground(this, NOTIF_ID, buildNotification(this, activeCount),
                        ServiceInfo.FOREGROUND_SERVICE_TYPE_DATA_SYNC);
            } else {
                startForeground(NOTIF_ID, buildNotification(this, activeCount));
            }
            running = true;
            acquireLocks();
            if (!timeoutScheduled) {
                timeoutScheduled = true;
                handler.postDelayed(budgetTimeout, java.util.concurrent.TimeUnit.HOURS.toMillis(5));
            }
            DownloadEngine engine = DownloadEngine.get(this);
            engine.start();
            if (intent != null && intent.hasExtra("action")) engine.handleNotifAction(intent);
        } catch (Exception e) {
            // Restricted starts must not leave the child transferring without service ownership.
            android.util.Log.w("aria2", "startForeground failed: " + e.getMessage());
            interruptionReported = true;
            DownloadEngine.get(this).interrupt("Android restricted background downloads. Open the app to resume.");
            stopInternal(true);
            return START_NOT_STICKY;
        }
        return START_STICKY;
    }

    /** Android 14 (API 34) timeout callback. */
    @Override
    public void onTimeout(int startId) { handleTimeout(); }

    /** Android 15 (API 35) typed timeout callback. */
    @Override
    public void onTimeout(int startId, int fgsType) { handleTimeout(); }

    private void handleTimeout() {
        interruptionReported = true;
        DownloadEngine.get(this).interrupt("Android background time limit reached. Recovery is scheduled; open the app to resume now.");
        stopInternal(true);
    }

    @Nullable
    @Override
    public IBinder onBind(Intent intent) { return null; }

    @Override
    public void onDestroy() {
        if (!interruptionReported) DownloadEngine.get(this).interrupt("Download service interrupted. Recovery is scheduled.");
        stopInternal(false);
        super.onDestroy();
    }

    private void stopInternal(boolean selfStop) {
        handler.removeCallbacks(budgetTimeout);
        timeoutScheduled = false;
        releaseLocks();
        running = false;
        try {
            ServiceCompat.stopForeground(this, ServiceCompat.STOP_FOREGROUND_REMOVE);
        } catch (Exception ignored) {}
        if (selfStop) stopSelf();
    }

    // ─── wake / wifi locks ────────────────────────────────────────────────────

    private void acquireLocks() {
        try {
            PowerManager pm = (PowerManager) getSystemService(Context.POWER_SERVICE);
            if (wakeLock == null && pm != null) {
                wakeLock = pm.newWakeLock(PowerManager.PARTIAL_WAKE_LOCK, LOCK_TAG);
                wakeLock.setReferenceCounted(false);
            }
            if (wakeLock != null && !wakeLock.isHeld()) wakeLock.acquire(java.util.concurrent.TimeUnit.HOURS.toMillis(5));

            WifiManager wm = (WifiManager) getApplicationContext().getSystemService(Context.WIFI_SERVICE);
            if (wifiLock == null && wm != null) {
                wifiLock = wm.createWifiLock(WifiManager.WIFI_MODE_FULL_HIGH_PERF, LOCK_TAG);
                wifiLock.setReferenceCounted(false);
            }
            if (wifiLock != null && !wifiLock.isHeld()) wifiLock.acquire();
        } catch (Exception ignored) {}
    }

    private void releaseLocks() {
        try { if (wakeLock != null && wakeLock.isHeld()) wakeLock.release(); } catch (Exception ignored) {}
        try { if (wifiLock != null && wifiLock.isHeld()) wifiLock.release(); } catch (Exception ignored) {}
    }

    // ─── notification ─────────────────────────────────────────────────────────

    static void ensureChannel(Context ctx) {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
            NotificationManager nm = (NotificationManager) ctx.getSystemService(Context.NOTIFICATION_SERVICE);
            if (nm != null && nm.getNotificationChannel(CHANNEL_ID) == null) {
                NotificationChannel ch = new NotificationChannel(
                        CHANNEL_ID, "Downloads", NotificationManager.IMPORTANCE_LOW);
                ch.setDescription("Download progress");
                ch.setShowBadge(false);
                nm.createNotificationChannel(ch);
            }
            if (nm != null) {
                nm.createNotificationChannel(new NotificationChannel(COMPLETED_CHANNEL,
                        "Completed downloads", NotificationManager.IMPORTANCE_DEFAULT));
                nm.createNotificationChannel(new NotificationChannel(FAILED_CHANNEL,
                        "Failed downloads", NotificationManager.IMPORTANCE_DEFAULT));
            }
        }
    }

    private static Notification buildNotification(Context ctx, int activeCount) {
        String text = activeCount == 1
                ? "Downloading 1 item"
                : "Downloading " + activeCount + " items";
        return new NotificationCompat.Builder(ctx, CHANNEL_ID)
                .setSmallIcon(android.R.drawable.stat_sys_download)
                .setContentTitle("DB World")
                .setContentText(text)
                .setContentIntent(openDownloadsPendingIntent(ctx))
                .setColor(DownloadNotifier.themeColor(ctx))
                .setOngoing(true)
                .setOnlyAlertOnce(true)
                .setPriority(NotificationCompat.PRIORITY_LOW)
                .build();
    }

    /** Tapping the notification brings the app forward and opens the Downloads page. */
    private static PendingIntent openDownloadsPendingIntent(Context ctx) {
        Intent intent = new Intent(ctx, MainActivity.class);
        intent.setFlags(Intent.FLAG_ACTIVITY_SINGLE_TOP | Intent.FLAG_ACTIVITY_NEW_TASK);
        intent.putExtra("openDownloads", true);
        int flags = PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE;
        return PendingIntent.getActivity(ctx, 1001, intent, flags);
    }
}
