package com.db.dbworld.app.appupdate.model;

import java.time.Instant;

public record AppDeviceDiagnostics(
        String availability,
        Instant checkedAt,
        long activeDevices,
        long staleDevices,
        long missingWebView,
        long backgroundRestricted,
        long batterySaver,
        long installPermissionDenied,
        long notificationsDisabled,
        long updateErrors,
        long liveBundleRollbacks,
        String reason
) {}
