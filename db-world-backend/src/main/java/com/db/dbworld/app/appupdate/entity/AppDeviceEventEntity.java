package com.db.dbworld.app.appupdate.entity;

import jakarta.persistence.*;
import lombok.*;

import java.time.Instant;

@Getter
@Setter
@Builder
@NoArgsConstructor
@AllArgsConstructor
@Entity
@Table(name = "app_device_event", schema = "db_world",
        indexes = @Index(name = "idx_app_device_event_install_time", columnList = "install_id,occurred_at"))
public class AppDeviceEventEntity {
    @Id
    @GeneratedValue(strategy = GenerationType.IDENTITY)
    private Long id;
    @Column(name = "install_id", nullable = false, length = 64)
    private String installId;
    @Column(name = "event_type", nullable = false, length = 32)
    private String eventType;
    @Column(name = "version_name", length = 40)
    private String versionName;
    @Column(name = "version_code")
    private Long versionCode;
    @Column(name = "bundle_id", length = 80)
    private String bundleId;
    @Column(name = "next_bundle_id", length = 80)
    private String nextBundleId;
    @Column(name = "rollback_bundle_id", length = 80)
    private String rollbackBundleId;
    @Column(name = "push_permission", length = 20)
    private String pushPermission;
    @Column(name = "detail", length = 1000)
    private String detail;
    @Column(name = "occurred_at", nullable = false)
    private Instant occurredAt;
}
