ALTER TABLE app_device
    ADD COLUMN frontend_source VARCHAR(12) NULL,
    ADD COLUMN next_bundle_id VARCHAR(80) NULL,
    ADD COLUMN downloaded_bundle_ids TEXT NULL,
    ADD COLUMN blocked_bundle_ids TEXT NULL,
    ADD COLUMN webview_version VARCHAR(80) NULL,
    ADD COLUMN webview_package VARCHAR(120) NULL,
    ADD COLUMN install_permission VARCHAR(20) NULL,
    ADD COLUMN notifications_enabled BOOLEAN NULL,
    ADD COLUMN notification_active VARCHAR(16) NULL,
    ADD COLUMN notification_completed VARCHAR(16) NULL,
    ADD COLUMN notification_failed VARCHAR(16) NULL,
    ADD COLUMN battery_saver BOOLEAN NULL,
    ADD COLUMN background_restricted BOOLEAN NULL,
    ADD COLUMN free_storage_bytes BIGINT NULL,
    ADD COLUMN last_update_error VARCHAR(400) NULL,
    ADD COLUMN last_update_error_at DATETIME(6) NULL;

CREATE TABLE IF NOT EXISTS app_device_event (
    id BIGINT NOT NULL AUTO_INCREMENT PRIMARY KEY,
    install_id VARCHAR(64) NOT NULL,
    event_type VARCHAR(32) NOT NULL,
    version_name VARCHAR(40) NULL,
    version_code BIGINT NULL,
    bundle_id VARCHAR(80) NULL,
    next_bundle_id VARCHAR(80) NULL,
    rollback_bundle_id VARCHAR(80) NULL,
    push_permission VARCHAR(20) NULL,
    detail VARCHAR(1000) NULL,
    occurred_at DATETIME(6) NOT NULL,
    INDEX idx_app_device_event_install_time (install_id, occurred_at)
);
