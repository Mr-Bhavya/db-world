package com.db.dbworld.app.appupdate.repository;

import com.db.dbworld.app.appupdate.entity.AppReleasePolicyEntity;
import org.springframework.data.jpa.repository.JpaRepository;

import java.util.List;

public interface AppReleasePolicyRepository extends JpaRepository<AppReleasePolicyEntity, Long> {
    List<AppReleasePolicyEntity> findAllByOrderByVersionCodeDesc();
}
