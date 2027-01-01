ALTER TABLE db_world.ingestion_jobs
    ADD COLUMN url_protected BOOLEAN NULL,
    ADD COLUMN tracking_snapshot_json JSON NULL;
