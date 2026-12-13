-- Runtime release operations are deliberately separate from the immutable build manifest.
-- Restored policies remain as audit rows but no longer affect the manifest.
CREATE TABLE IF NOT EXISTS app_release_policy (
    version_code BIGINT NOT NULL PRIMARY KEY,
    release_audience VARCHAR(10) NULL,
    min_supported_code BIGINT NULL,
    active BOOLEAN NOT NULL DEFAULT TRUE,
    audit_action VARCHAR(20) NOT NULL,
    created_at DATETIME(6) NOT NULL,
    created_by VARCHAR(100) NOT NULL,
    updated_at DATETIME(6) NOT NULL,
    updated_by VARCHAR(100) NOT NULL,
    CONSTRAINT chk_app_release_policy_audience
        CHECK (release_audience IS NULL OR release_audience IN ('admin', 'all')),
    CONSTRAINT chk_app_release_policy_minimum
        CHECK (min_supported_code IS NULL OR min_supported_code >= 0)
);

-- One row per bundle preserves the complete withdrawal audit and makes current-bundle
-- enforcement a cheap primary-key lookup.
CREATE TABLE IF NOT EXISTS app_live_bundle_withdrawal (
    bundle_id VARCHAR(80) NOT NULL PRIMARY KEY,
    withdrawn_at DATETIME(6) NOT NULL,
    withdrawn_by VARCHAR(100) NOT NULL
);
