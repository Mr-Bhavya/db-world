-- V8: Android install tracking for the admin App Devices page, and a per-install link on push
-- tokens so an update reminder reaches the outdated device instead of every device of the user.

CREATE TABLE IF NOT EXISTS app_device (
    id BIGINT NOT NULL AUTO_INCREMENT PRIMARY KEY,
    install_id VARCHAR(64) NOT NULL,
    user_id BIGINT NULL,
    platform VARCHAR(20) NOT NULL,
    version_name VARCHAR(40) NULL,
    version_code BIGINT NULL,
    bundle_id VARCHAR(80) NULL,
    native_fingerprint VARCHAR(64) NULL,
    os_version VARCHAR(40) NULL,
    sdk_int INT NULL,
    device_model VARCHAR(100) NULL,
    manufacturer VARCHAR(100) NULL,
    push_permission VARCHAR(20) NULL,
    rollback_bundle_id VARCHAR(80) NULL,
    first_seen_at DATETIME(6) NOT NULL,
    last_seen_at DATETIME(6) NOT NULL,
    CONSTRAINT uk_app_device_install UNIQUE (install_id),
    INDEX idx_app_device_user (user_id),
    INDEX idx_app_device_last_seen (last_seen_at)
);

SET @stmt = (SELECT IF(
    (SELECT COUNT(*) FROM information_schema.TABLES WHERE TABLE_SCHEMA = DATABASE()
      AND TABLE_NAME = 'push_device_token') > 0
    AND (SELECT COUNT(*) FROM information_schema.COLUMNS WHERE TABLE_SCHEMA = DATABASE()
      AND TABLE_NAME = 'push_device_token' AND COLUMN_NAME = 'install_id') = 0,
    'ALTER TABLE push_device_token ADD COLUMN install_id VARCHAR(64) NULL',
    'DO 0'));
PREPARE step FROM @stmt; EXECUTE step; DEALLOCATE PREPARE step;

SET @stmt = (SELECT IF(
    (SELECT COUNT(*) FROM information_schema.TABLES WHERE TABLE_SCHEMA = DATABASE()
      AND TABLE_NAME = 'push_device_token') > 0
    AND (SELECT COUNT(*) FROM information_schema.STATISTICS WHERE TABLE_SCHEMA = DATABASE()
      AND TABLE_NAME = 'push_device_token' AND INDEX_NAME = 'idx_push_device_install') = 0,
    'CREATE INDEX idx_push_device_install ON push_device_token (install_id)',
    'DO 0'));
PREPARE step FROM @stmt; EXECUTE step; DEALLOCATE PREPARE step;
