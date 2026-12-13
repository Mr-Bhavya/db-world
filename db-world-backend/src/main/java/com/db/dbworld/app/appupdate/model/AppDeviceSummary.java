package com.db.dbworld.app.appupdate.model;

import com.db.dbworld.app.appupdate.service.LiveRolloutService.PublishedBundle;
import com.db.dbworld.app.appupdate.service.LiveRolloutService.Rollout;

import java.time.Instant;
import java.util.List;

/**
 * Version adoption across Android installs seen in the last {@code activeDays} days.
 *
 * @param latest          newest published release, or null while it cannot be resolved
 * @param pushReachable   behind or required installs that have a push token, so a reminder can reach them
 */
public record AppDeviceSummary(
        LatestRelease latest,
        int activeDays,
        int activeDevices,
        int latestCount,
        int behindCount,
        int requiredCount,
        int unknownCount,
        int pushReachable,
        int rollbackCount,
        int onPublishedBundle,
        List<VersionCount> versions,
        List<BundleCount> bundles,
        Rollout rollout,
        PublishedBundle publishedBundle
) {

    public record LatestRelease(String versionName, long versionCode, long minSupportedCode,
                                String releaseAudience, boolean mandatory, long sizeBytes,
                                String sha256, String changelog, String apkUrl, Instant publishedAt) {}

    public record VersionCount(String versionName, int devices, Integer releasesBehind) {}

    public record BundleCount(String bundleId, int devices, boolean published) {}
}
