-- Older installs acquire the key at their next check-in. Do not infer identity from model names.
SET @stmt = (SELECT IF(
    (SELECT COUNT(*) FROM information_schema.COLUMNS WHERE TABLE_SCHEMA = DATABASE()
      AND TABLE_NAME = 'app_device' AND COLUMN_NAME = 'device_key') = 0,
    'ALTER TABLE app_device ADD COLUMN device_key VARCHAR(64) NULL',
    'DO 0'));
PREPARE step FROM @stmt; EXECUTE step; DEALLOCATE PREPARE step;

SET @stmt = (SELECT IF(
    (SELECT COUNT(*) FROM information_schema.STATISTICS WHERE TABLE_SCHEMA = DATABASE()
      AND TABLE_NAME = 'app_device' AND INDEX_NAME = 'uk_app_device_key') = 0,
    'ALTER TABLE app_device ADD CONSTRAINT uk_app_device_key UNIQUE (device_key)',
    'DO 0'));
PREPARE step FROM @stmt; EXECUTE step; DEALLOCATE PREPARE step;
