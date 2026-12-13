package com.db.dbworld.app.appupdate.entity;

import jakarta.persistence.*;
import lombok.*;

import java.time.LocalDateTime;

@Entity
@Table(name = "app_live_bundle_withdrawal", schema = "db_world")
@Getter @Setter @NoArgsConstructor @AllArgsConstructor @Builder
public class AppLiveBundleWithdrawalEntity {

    @Id
    @Column(name = "bundle_id", length = 80)
    private String bundleId;

    @Column(name = "withdrawn_at", nullable = false)
    private LocalDateTime withdrawnAt;

    @Column(name = "withdrawn_by", length = 100, nullable = false)
    private String withdrawnBy;
}
