package com.db.dbworld.app.appupdate.repository;

import com.db.dbworld.app.appupdate.entity.AppDeviceEventEntity;
import org.springframework.data.domain.Pageable;
import org.springframework.data.jpa.repository.JpaRepository;

import java.util.List;

public interface AppDeviceEventRepository extends JpaRepository<AppDeviceEventEntity, Long> {
    List<AppDeviceEventEntity> findByInstallIdOrderByOccurredAtDesc(String installId, Pageable pageable);
}
