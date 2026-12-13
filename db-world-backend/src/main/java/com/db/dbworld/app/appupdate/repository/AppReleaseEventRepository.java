package com.db.dbworld.app.appupdate.repository;

import com.db.dbworld.app.appupdate.entity.AppReleaseEventEntity;
import org.springframework.data.domain.Pageable;
import org.springframework.data.jpa.repository.JpaRepository;

import java.util.List;

public interface AppReleaseEventRepository extends JpaRepository<AppReleaseEventEntity, Long> {
    List<AppReleaseEventEntity> findByIdLessThanOrderByIdDesc(Long id, Pageable pageable);
    List<AppReleaseEventEntity> findAllByOrderByIdDesc(Pageable pageable);
}
