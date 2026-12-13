package com.db.dbworld.app.appupdate.model;

import java.time.Instant;
import java.util.List;

/** One install as shown on the admin App Devices page. */
public record AppDeviceRow(
        String installId,
        Long userId,
        String userName,
        String email,
        String versionName,
        Long versionCode,
        UpdateStatus status,
        Integer releasesBehind,
        Long daysBehind,
        String bundleId,
        boolean onPublishedBundle,
        String rollbackBundleId,
        String osVersion,
        Integer sdkInt,
        String deviceModel,
        String manufacturer,
        String pushPermission,
        boolean pushReachable,
        String frontendSource,
        String nextBundleId,
        List<String> downloadedBundleIds,
        List<String> blockedBundleIds,
        String webViewVersion,
        String webViewPackage,
        String installPermission,
        Boolean notificationsEnabled,
        String notificationActive,
        String notificationCompleted,
        String notificationFailed,
        Boolean batterySaver,
        Boolean backgroundRestricted,
        Long freeStorageBytes,
        String lastUpdateError,
        Instant lastUpdateErrorAt,
        Instant firstSeenAt,
        Instant lastSeenAt
) {

    /** Where an install stands against the latest published release. */
    public enum UpdateStatus {
        /** Running the latest release or newer. */
        LATEST,
        /** Older than the latest release, but still supported. */
        BEHIND,
        /** Below the minimum supported version: the app forces the update. */
        REQUIRED,
        /** No version reported, or no release has been published. */
        UNKNOWN
    }
}
