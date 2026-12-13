package com.db.dbworld.app.appupdate.entity;

import jakarta.persistence.*;
import lombok.*;

import java.time.LocalDateTime;

@Entity
@Table(name = "app_release_policy", schema = "db_world")
@Getter @Setter @NoArgsConstructor @AllArgsConstructor @Builder
public class AppReleasePolicyEntity {

    @Id
    @Column(name = "version_code")
    private Long versionCode;

    @Column(name = "release_audience", length = 10)
    private String releaseAudience;

    @Column(name = "min_supported_code")
    private Long minSupportedCode;

    @Column(name = "active", nullable = false)
    private boolean active;

    @Column(name = "audit_action", length = 20, nullable = false)
    private String auditAction;

    @Column(name = "created_at", nullable = false)
    private LocalDateTime createdAt;

    @Column(name = "created_by", length = 100, nullable = false)
    private String createdBy;

    @Column(name = "updated_at", nullable = false)
    private LocalDateTime updatedAt;

    @Column(name = "updated_by", length = 100, nullable = false)
    private String updatedBy;
}
