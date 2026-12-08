SET @stmt = (SELECT IF(
    (SELECT COUNT(*) FROM information_schema.TABLES WHERE TABLE_SCHEMA = DATABASE()
      AND TABLE_NAME = 'refresh_token') > 0
    AND
    (SELECT COUNT(*) FROM information_schema.COLUMNS WHERE TABLE_SCHEMA = DATABASE()
      AND TABLE_NAME = 'refresh_token' AND COLUMN_NAME = 'replaced_by') = 0,
    'ALTER TABLE refresh_token ADD COLUMN replaced_by BINARY(16) NULL',
    'DO 0'));
PREPARE step FROM @stmt; EXECUTE step; DEALLOCATE PREPARE step;
