package com.db.dbworld.app.appupdate.model;

import java.time.Instant;

public record AppDeviceEvent(
        long id,
        String installId,
        String type,
        String versionName,
        Long versionCode,
        String bundleId,
        String nextBundleId,
        String rollbackBundleId,
        String pushPermission,
        String detail,
        Instant occurredAt
) {}
