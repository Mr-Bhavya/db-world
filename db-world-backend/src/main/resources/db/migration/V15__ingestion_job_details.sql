ALTER TABLE db_world.ingestion_jobs
    ADD COLUMN allow_duplicate BOOLEAN NULL,
    ADD COLUMN review_tracks BOOLEAN NULL,
    ADD COLUMN expected_size BIGINT NULL,
    ADD COLUMN local_file_path VARCHAR(1000) NULL,
    ADD COLUMN playlist_item_count INT NULL,
    ADD COLUMN playlist_items_json JSON NULL;
