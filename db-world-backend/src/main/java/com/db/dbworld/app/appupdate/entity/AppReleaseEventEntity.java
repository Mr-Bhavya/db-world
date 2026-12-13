package com.db.dbworld.app.appupdate.entity;

import jakarta.persistence.*;
import lombok.*;

import java.time.LocalDateTime;

@Entity
@Table(name = "app_release_event", schema = "db_world")
@Getter @Setter @NoArgsConstructor @AllArgsConstructor @Builder
public class AppReleaseEventEntity {

    @Id
    @GeneratedValue(strategy = GenerationType.IDENTITY)
    private Long id;

    @Column(name = "action", length = 40, nullable = false)
    private String action;

    @Column(name = "actor", length = 100, nullable = false)
    private String actor;

    @Column(name = "reason", length = 500)
    private String reason;

    @Column(name = "target_type", length = 20, nullable = false)
    private String targetType;

    @Column(name = "target", length = 120, nullable = false)
    private String target;

    @Lob
    @Column(name = "before_state", columnDefinition = "TEXT")
    private String beforeState;

    @Lob
    @Column(name = "after_state", columnDefinition = "TEXT")
    private String afterState;

    @Column(name = "outcome", length = 20, nullable = false)
    private String outcome;

    @Column(name = "occurred_at", nullable = false)
    private LocalDateTime occurredAt;
}
