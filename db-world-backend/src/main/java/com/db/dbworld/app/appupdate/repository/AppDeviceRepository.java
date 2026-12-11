package com.db.dbworld.app.appupdate.repository;

import com.db.dbworld.app.appupdate.entity.AppDeviceEntity;
import org.springframework.data.domain.Pageable;
import org.springframework.data.jpa.repository.JpaRepository;

import java.time.Instant;
import java.util.List;
import java.util.Optional;

public interface AppDeviceRepository extends JpaRepository<AppDeviceEntity, Long> {

    Optional<AppDeviceEntity> findByInstallId(String installId);
    Optional<AppDeviceEntity> findByDeviceKey(String deviceKey);

    /** Installs seen since {@code since}, most recently seen first. */
    List<AppDeviceEntity> findByLastSeenAtAfterOrderByLastSeenAtDesc(Instant since, Pageable page);
}
