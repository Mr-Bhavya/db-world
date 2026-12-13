-- Append-only audit history for runtime release operations. V12 remains reserved for device
-- telemetry, so release operations use the next available version.
CREATE TABLE IF NOT EXISTS app_release_event (
    id BIGINT NOT NULL AUTO_INCREMENT PRIMARY KEY,
    action VARCHAR(40) NOT NULL,
    actor VARCHAR(100) NOT NULL,
    reason VARCHAR(500) NULL,
    target_type VARCHAR(20) NOT NULL,
    target VARCHAR(120) NOT NULL,
    before_state TEXT NULL,
    after_state TEXT NULL,
    outcome VARCHAR(20) NOT NULL,
    occurred_at DATETIME(6) NOT NULL,
    INDEX idx_app_release_event_occurred (occurred_at),
    INDEX idx_app_release_event_target (target_type, target)
);
