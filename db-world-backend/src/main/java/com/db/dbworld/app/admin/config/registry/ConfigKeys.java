package com.db.dbworld.app.admin.config.registry;

/** Canonical dotted keys for every managed setting. Referenced by the catalog and consumers. */
public final class ConfigKeys {
    private ConfigKeys() {}

    // Recommendations
    public static final String RECOMMEND_GENRE_ENABLED              = "recommend.genre.enabled";
    public static final String RECOMMEND_GENRE_TOP_N                = "recommend.genre.top-n";
    public static final String RECOMMEND_GENRE_MIN_ENGAGED_RECORDS  = "recommend.genre.min-engaged-records";
    public static final String RECOMMEND_GENRE_COMPLETION_THRESHOLD = "recommend.genre.completion-threshold";
    public static final String RECOMMEND_GENRE_CACHE_TTL_MIN        = "recommend.genre.cache-ttl-min";
    public static final String RECOMMEND_REWATCH_ENABLED            = "recommend.rewatch.enabled";
    public static final String RECOMMEND_REWATCH_REFRESH_CRON       = "recommend.rewatch.refresh-cron";
    public static final String RECOMMEND_REWATCH_WINDOW_DAYS        = "recommend.rewatch.window-days";
    public static final String RECOMMEND_REWATCH_MIN_SCORE          = "recommend.rewatch.min-score";
    public static final String RECOMMEND_REWATCH_TOP_N              = "recommend.rewatch.top-n";

    // Tracking
    public static final String TRACKING_ENABLED                     = "tracking.enabled";
    public static final String TRACKING_BATCH_TICK_MS               = "tracking.batch-tick-ms";
    public static final String TRACKING_MAX_BYTES_PER_TICK          = "tracking.max-bytes-per-tick";
    public static final String TRACKING_MAX_ACCUMULATOR_ENTRIES     = "tracking.max-accumulator-entries";
    public static final String TRACKING_STREAM_TIMEOUT_MIN          = "tracking.stream-timeout-min";
    public static final String TRACKING_DOWNLOAD_TIMEOUT_MIN        = "tracking.download-timeout-min";
    public static final String TRACKING_SWEEPER_TICK_MS             = "tracking.sweeper-tick-ms";
    public static final String TRACKING_EVENT_RETENTION_DAYS        = "tracking.event-retention-days";
    public static final String TRACKING_SEARCH_PREFIX_COLLAPSE_SEC  = "tracking.search-prefix-collapse-sec";

    // Weather
    public static final String WEATHER_CACHE_TTL_SECONDS            = "weather.openweather.cache-ttl-seconds";

    // CDN signing (secret stays in env — NOT here)
    public static final String CDN_SIGNING_ENABLED                  = "app.cdn.signing.enabled";
    public static final String CDN_SIGNING_STREAM_TTL_SECONDS       = "app.cdn.signing.stream-ttl-seconds";
    public static final String CDN_SIGNING_DOWNLOAD_TTL_SECONDS     = "app.cdn.signing.download-ttl-seconds";

    // Document Wallet
    public static final String WALLET_MAX_FILE_SIZE_BYTES           = "wallet.max-file-size-bytes";
    public static final String WALLET_ALLOWED_CONTENT_TYPES         = "wallet.allowed-content-types";

    // Cinema catalog
    // When true, a DRAFT record is auto-published (and its "new title" push fires) the moment its
    // first media file finishes ingesting — otherwise an admin publishes it manually.
    public static final String CINEMA_RECORD_AUTO_PUBLISH           = "cinema.record.auto-publish-on-media";
    public static final String CINEMA_AI_EDITORIAL_BASE_URL         = "cinema.ai-editorial.base-url";
    public static final String CINEMA_AI_EDITORIAL_MODEL            = "cinema.ai-editorial.model";
    public static final String CINEMA_AI_EDITORIAL_TIMEOUT_SECONDS  = "cinema.ai-editorial.timeout-seconds";
    public static final String CINEMA_AI_EDITORIAL_BATCH_SIZE       = "cinema.ai-editorial.batch-size";

    // IPO Tracker (IPO Guru API key is a SECRET — read from env IPO_GURU_API_KEY, not here)
    // Poll cadence is NOT a setting here — it lives in scheduler_job_config (job id "ipo-poll"),
    // admin-editable via the Scheduler page like every other cron job.
    public static final String IPO_SOURCES_ENABLED                  = "ipo.sources.enabled";
    public static final String IPO_IPOGURU_BASE_URL                 = "ipo.ipoguru.base-url";
    // Per-source API base URLs — the host+prefix each adapter prepends to its (in-code) path
    // templates, so a source can be repointed from the admin console without a redeploy if an
    // upstream host/path changes. Blank/unset falls back to the adapter's built-in default.
    public static final String IPO_NSE_BASE_URL                     = "ipo.nse.base-url";
    public static final String IPO_CHITTORGARH_BASE_URL             = "ipo.chittorgarh.base-url";
    public static final String IPO_INVESTORGAIN_BASE_URL            = "ipo.investorgain.base-url";
    public static final String IPO_IPOGURU_LIST_PATH                 = "ipo.ipoguru.list-path";
    public static final String IPO_NSE_HOME_PATH                     = "ipo.nse.home-path";
    public static final String IPO_NSE_CURRENT_PATH                  = "ipo.nse.current-path";
    public static final String IPO_NSE_UPCOMING_PATH                 = "ipo.nse.upcoming-path";
    public static final String IPO_NSE_DETAIL_PATH                   = "ipo.nse.detail-path";
    public static final String IPO_NSE_HOLIDAY_PATH                  = "ipo.nse.holiday-path";
    public static final String IPO_CHITTORGARH_LIST_PATH             = "ipo.chittorgarh.list-path";
    public static final String IPO_INVESTORGAIN_REPORT_PATH          = "ipo.investorgain.report-path";
    public static final String IPO_INVESTORGAIN_GMP_PATH             = "ipo.investorgain.gmp-path";
    public static final String IPO_INVESTORGAIN_SUBSCRIPTION_PATH    = "ipo.investorgain.subscription-path";
    public static final String IPO_INVESTORGAIN_LIVE_REPORT_PATH     = "ipo.investorgain.live-report-path";
    public static final String IPO_INVESTORGAIN_DASHBOARD_PATH       = "ipo.investorgain.dashboard-path";
    public static final String IPO_INVESTORGAIN_DETAIL_PATH          = "ipo.investorgain.detail-path";
    // How many per-IPO investorgain detail fetches one refresh pass may spend. Candidates are
    // rotated least-recently-refreshed first, so this sets how FAST every tracked IPO comes round,
    // not which ones ever do.
    public static final String IPO_INVESTORGAIN_FETCH_BUDGET        = "ipo.investorgain.fetch-budget";
    public static final String IPO_GMP_NOTIFY_THRESHOLD_PCT         = "ipo.gmp.notify-threshold-pct";
    // Notification hygiene. GMP pushes ship OFF: a grey-market number moves all day, and pushing
    // every move produced 28 notifications in five hours from a single afternoon's polling.
    public static final String IPO_GMP_NOTIFY_ENABLED               = "ipo.gmp.notify-enabled";
    public static final String IPO_GMP_NOTIFY_MIN_ABSOLUTE          = "ipo.gmp.notify-min-absolute";
    public static final String IPO_NOTIFY_COOLDOWN_HOURS            = "ipo.notify.cooldown-hours";
    public static final String IPO_NOTIFY_MAX_PER_DAY               = "ipo.notify.max-per-day";
    public static final String IPO_NOTIFY_DIGEST_THRESHOLD          = "ipo.notify.digest-threshold";
    // List view: drop long-since-listed IPOs so the list stays "current" (0 = never hide).
    public static final String IPO_LIST_HIDE_LISTED_AFTER_DAYS      = "ipo.list.hide-listed-after-days";
    // Notification quiet-hours + non-trading-day gating (Indian market calendar). Hours are IST;
    // holidays are a comma-separated ISO-date list (weekends are always non-trading, no need to list).
    public static final String IPO_NOTIFY_WINDOW_START_HOUR         = "ipo.notify.window-start-hour";
    public static final String IPO_NOTIFY_WINDOW_END_HOUR           = "ipo.notify.window-end-hour";
    public static final String IPO_MARKET_HOLIDAYS                  = "ipo.market.holidays";
    // System-managed: NSE trading holidays auto-fetched yearly, unioned with the manual list above.
    public static final String IPO_MARKET_HOLIDAYS_AUTO            = "ipo.market.holidays.auto";

    // Push notifications (FCM). The Firebase service-account credentials are a SECRET — read from
    // env (not a setting here), same as the IPO Guru API key.
    public static final String PUSH_ENABLED                         = "push.enabled";
    public static final String PUSH_IPO_TOPIC                       = "push.ipo.topic";
    // How long (seconds) FCM keeps trying to deliver a push before dropping it as stale — so a
    // device offline for days doesn't get a flood of old notifications on reconnect. 0 = FCM default.
    public static final String PUSH_TTL_SECONDS                     = "push.ttl-seconds";

    // Android live web-bundle rollout. A device downloads a new bundle only when its stable bucket
    // (hash of install id and bundle id, 0 to 99) is below the percentage and the rollout is not paused.
    public static final String LIVE_UPDATE_ROLLOUT_PERCENT          = "app-update.live.rollout-percent";
    public static final String LIVE_UPDATE_PAUSED                   = "app-update.live.paused";
    public static final String APK_MANIFEST_URL                     = "app-update.apk.manifest-url";

    // Media Ingestion — interactive audio/subtitle track review (opt-in per job).
    public static final String INGESTION_TRACK_REVIEW_ENABLED         = "ingestion.track-review.enabled";
    public static final String INGESTION_TRACK_REVIEW_TIMEOUT_MINUTES = "ingestion.track-review.timeout-minutes";
    // Max CPU threads for the heavy media tools (ffmpeg storyboard decode + 7z extraction). 0 = all cores.
    public static final String INGESTION_PROCESSING_THREADS           = "ingestion.processing-threads";
    // Master switch for scrub-preview storyboard generation during ingestion.
    public static final String INGESTION_STORYBOARD_ENABLED           = "ingestion.storyboard.enabled";

    // Media Library — largest share of media_files one MediaSync scan may delete before it refuses.
    public static final String MEDIA_SYNC_MAX_REMOVAL_PERCENT         = "media.sync.max-removal-percent";

    // Scheduler — how long scheduler_job_history rows are kept before the nightly prune.
    public static final String SCHEDULER_HISTORY_RETENTION_DAYS        = "scheduler.history.retention-days";
    public static final String SCHEDULER_HISTORY_RETENTION_DAYS_FREQUENT = "scheduler.history.retention-days-frequent";

    // System Health — phone alerts raised from the host's `dbworldctl doctor` report. Where the
    // report lives is boot-time config (dbworld.host-health.report-path), not a setting here.
    public static final String SYSTEM_HEALTH_ALERTS_ENABLED          = "system.health.alerts-enabled";
    public static final String SYSTEM_HEALTH_ALERT_ON_WARN           = "system.health.alert-on-warn";
}
