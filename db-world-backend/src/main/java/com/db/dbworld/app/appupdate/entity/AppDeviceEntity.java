package com.db.dbworld.app.appupdate.entity;

import jakarta.persistence.*;
import lombok.*;

import java.time.Instant;

/**
 * One Android device, with its current installation id and optional app-scoped device key.
 * Each check-in overwrites the row with what the device is running now, so admins can see
 * how many installs lag behind the latest release and which live bundle they run.
 */
@Getter
@Setter
@Entity
@Builder(toBuilder = true)
@NoArgsConstructor
@AllArgsConstructor
@Table(name = "app_device", schema = "db_world",
    uniqueConstraints = {
        @UniqueConstraint(name = "uk_app_device_install", columnNames = "install_id"),
        @UniqueConstraint(name = "uk_app_device_key", columnNames = "device_key")
    },
    indexes = {
        @Index(name = "idx_app_device_user", columnList = "user_id"),
        @Index(name = "idx_app_device_last_seen", columnList = "last_seen_at")
    })
public class AppDeviceEntity {

    @Id
    @GeneratedValue(strategy = GenerationType.IDENTITY)
    private Long id;

    @Column(name = "install_id", nullable = false, length = 64)
    private String installId;

    /** SHA-256 of the package namespace and Android's signing-key/user/device-scoped identifier. */
    @Column(name = "device_key", length = 64)
    private String deviceKey;

    /** Last account signed in on this install. */
    @Column(name = "user_id")
    private Long userId;

    @Column(name = "platform", nullable = false, length = 20)
    private String platform;

    @Column(name = "version_name", length = 40)
    private String versionName;

    @Column(name = "version_code")
    private Long versionCode;

    /** Live web bundle in use; null when the bundle shipped inside the APK is running. */
    @Column(name = "bundle_id", length = 80)
    private String bundleId;

    @Column(name = "native_fingerprint", length = 64)
    private String nativeFingerprint;

    @Column(name = "os_version", length = 40)
    private String osVersion;

    @Column(name = "sdk_int")
    private Integer sdkInt;

    @Column(name = "device_model", length = 100)
    private String deviceModel;

    @Column(name = "manufacturer", length = 100)
    private String manufacturer;

    /** granted | denied | prompt, as the app last saw it. */
    @Column(name = "push_permission", length = 20)
    private String pushPermission;

    /** Live bundle the device most recently rolled back from, if any. */
    @Column(name = "rollback_bundle_id", length = 80)
    private String rollbackBundleId;

    @Column(name = "frontend_source", length = 12)
    private String frontendSource;
    @Column(name = "next_bundle_id", length = 80)
    private String nextBundleId;
    @Column(name = "downloaded_bundle_ids", columnDefinition = "TEXT")
    private String downloadedBundleIds;
    @Column(name = "blocked_bundle_ids", columnDefinition = "TEXT")
    private String blockedBundleIds;
    @Column(name = "webview_version", length = 80)
    private String webViewVersion;
    @Column(name = "webview_package", length = 120)
    private String webViewPackage;
    @Column(name = "install_permission", length = 20)
    private String installPermission;
    @Column(name = "notifications_enabled")
    private Boolean notificationsEnabled;
    @Column(name = "notification_active", length = 16)
    private String notificationActive;
    @Column(name = "notification_completed", length = 16)
    private String notificationCompleted;
    @Column(name = "notification_failed", length = 16)
    private String notificationFailed;
    @Column(name = "battery_saver")
    private Boolean batterySaver;
    @Column(name = "background_restricted")
    private Boolean backgroundRestricted;
    @Column(name = "free_storage_bytes")
    private Long freeStorageBytes;
    @Column(name = "last_update_error", length = 400)
    private String lastUpdateError;
    @Column(name = "last_update_error_at")
    private Instant lastUpdateErrorAt;

    @Column(name = "first_seen_at", nullable = false)
    private Instant firstSeenAt;

    @Column(name = "last_seen_at", nullable = false)
    private Instant lastSeenAt;
}
