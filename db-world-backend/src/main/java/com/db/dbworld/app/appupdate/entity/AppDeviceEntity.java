package com.db.dbworld.app.appupdate.entity;

import jakarta.persistence.*;
import lombok.*;

import java.time.Instant;

/**
 * One installed copy of the Android app, identified by a random id the app generates on first
 * launch. Each check-in overwrites the row with what the device is running now, so admins can see
 * how many installs lag behind the latest release and which live bundle they run.
 */
@Getter
@Setter
@Entity
@Builder
@NoArgsConstructor
@AllArgsConstructor
@Table(name = "app_device", schema = "db_world",
    uniqueConstraints = @UniqueConstraint(name = "uk_app_device_install", columnNames = "install_id"),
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

    @Column(name = "first_seen_at", nullable = false)
    private Instant firstSeenAt;

    @Column(name = "last_seen_at", nullable = false)
    private Instant lastSeenAt;
}
