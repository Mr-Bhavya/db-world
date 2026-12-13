package com.db.dbworld.app.appupdate.service;

import com.db.dbworld.app.appupdate.entity.AppReleasePolicyEntity;
import com.db.dbworld.app.appupdate.model.AppVersionInfo;
import com.db.dbworld.app.appupdate.repository.AppReleasePolicyRepository;
import lombok.RequiredArgsConstructor;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import java.time.LocalDateTime;
import java.util.List;
import java.util.Locale;

@Service
@RequiredArgsConstructor
public class AppReleasePolicyService {

    public record ReleasePolicy(
            long versionCode,
            String releaseAudience,
            Long minSupportedCode,
            boolean active,
            String action,
            LocalDateTime createdAt,
            String createdBy,
            LocalDateTime updatedAt,
            String updatedBy
    ) {}

    private final AppReleasePolicyRepository repository;
    private final AppReleaseEventService events;

    public AppVersionInfo effective(AppVersionInfo manifest) {
        if (manifest == null) {
            return null;
        }
        return repository.findById(manifest.versionCode())
                .filter(AppReleasePolicyEntity::isActive)
                .map(policy -> new AppVersionInfo(
                        manifest.versionCode(),
                        manifest.versionName(),
                        manifest.apkUrl(),
                        manifest.mandatory(),
                        policy.getMinSupportedCode() == null
                                ? manifest.minSupportedCode() : policy.getMinSupportedCode(),
                        manifest.changelog(),
                        manifest.sizeBytes(),
                        policy.getReleaseAudience() == null
                                ? manifest.releaseAudience() : policy.getReleaseAudience(),
                        manifest.sha256()))
                .orElse(manifest);
    }

    @Transactional(readOnly = true)
    public List<ReleasePolicy> list() {
        return repository.findAllByOrderByVersionCodeDesc().stream().map(this::toModel).toList();
    }

    @Transactional
    public ReleasePolicy update(long versionCode, String releaseAudience, Long minSupportedCode,
                                String updatedBy) {
        return update(versionCode, releaseAudience, minSupportedCode, updatedBy, null);
    }

    @Transactional
    public ReleasePolicy update(long versionCode, String releaseAudience, Long minSupportedCode,
                                String updatedBy, String reason) {
        validateVersionCode(versionCode);
        String audience = normalizeAudience(releaseAudience);
        validateMinimum(versionCode, minSupportedCode);
        if (audience == null && minSupportedCode == null) {
            throw new IllegalArgumentException("At least one policy override is required");
        }
        AppReleasePolicyEntity policy = mutationRow(versionCode, updatedBy);
        ReleasePolicy before = newPolicy(policy) ? null : toModel(policy);
        policy.setReleaseAudience(audience);
        policy.setMinSupportedCode(minSupportedCode);
        policy.setActive(true);
        policy.setAuditAction("UPDATE");
        ReleasePolicy after = toModel(repository.save(policy));
        events.record("UPDATE", updatedBy, reason, "APK_RELEASE",
                String.valueOf(versionCode), before, after);
        return after;
    }

    @Transactional
    public ReleasePolicy promote(long versionCode, String updatedBy) {
        return promote(versionCode, updatedBy, null);
    }

    @Transactional
    public ReleasePolicy promote(long versionCode, String updatedBy, String reason) {
        return setAudience(versionCode, "all", updatedBy, "PROMOTE", reason);
    }

    @Transactional
    public ReleasePolicy restrict(long versionCode, String updatedBy) {
        return restrict(versionCode, updatedBy, null);
    }

    @Transactional
    public ReleasePolicy restrict(long versionCode, String updatedBy, String reason) {
        return setAudience(versionCode, "admin", updatedBy, "RESTRICT", reason);
    }

    @Transactional
    public ReleasePolicy restore(long versionCode, String updatedBy) {
        return restore(versionCode, updatedBy, null);
    }

    @Transactional
    public ReleasePolicy restore(long versionCode, String updatedBy, String reason) {
        validateVersionCode(versionCode);
        AppReleasePolicyEntity policy = mutationRow(versionCode, updatedBy);
        ReleasePolicy before = newPolicy(policy) ? null : toModel(policy);
        policy.setReleaseAudience(null);
        policy.setMinSupportedCode(null);
        policy.setActive(false);
        policy.setAuditAction("RESTORE");
        ReleasePolicy after = toModel(repository.save(policy));
        events.record("RESTORE", updatedBy, reason, "APK_RELEASE",
                String.valueOf(versionCode), before, after);
        return after;
    }

    private ReleasePolicy setAudience(long versionCode, String audience, String updatedBy,
                                      String action, String reason) {
        validateVersionCode(versionCode);
        AppReleasePolicyEntity policy = mutationRow(versionCode, updatedBy);
        ReleasePolicy before = newPolicy(policy) ? null : toModel(policy);
        policy.setReleaseAudience(audience);
        policy.setActive(true);
        policy.setAuditAction(action);
        validateMinimum(versionCode, policy.getMinSupportedCode());
        ReleasePolicy after = toModel(repository.save(policy));
        events.record(action, updatedBy, reason, "APK_RELEASE",
                String.valueOf(versionCode), before, after);
        return after;
    }

    private AppReleasePolicyEntity mutationRow(long versionCode, String updatedBy) {
        LocalDateTime now = LocalDateTime.now();
        String actor = updatedBy == null || updatedBy.isBlank() ? "admin" : updatedBy.trim();
        return repository.findById(versionCode)
                .map(policy -> {
                    policy.setUpdatedAt(now);
                    policy.setUpdatedBy(actor);
                    return policy;
                })
                .orElseGet(() -> AppReleasePolicyEntity.builder()
                        .versionCode(versionCode)
                        .createdAt(now)
                        .createdBy(actor)
                        .updatedAt(now)
                        .updatedBy(actor)
                        .build());
    }

    private ReleasePolicy toModel(AppReleasePolicyEntity policy) {
        return new ReleasePolicy(
                policy.getVersionCode(),
                policy.getReleaseAudience(),
                policy.getMinSupportedCode(),
                policy.isActive(),
                policy.getAuditAction(),
                policy.getCreatedAt(),
                policy.getCreatedBy(),
                policy.getUpdatedAt(),
                policy.getUpdatedBy());
    }

    private static boolean newPolicy(AppReleasePolicyEntity policy) {
        return policy.getAuditAction() == null;
    }

    private static void validateVersionCode(long versionCode) {
        if (versionCode <= 0) {
            throw new IllegalArgumentException("versionCode must be positive");
        }
    }

    private static void validateMinimum(long versionCode, Long minimum) {
        if (minimum != null && (minimum < 0 || minimum > versionCode)) {
            throw new IllegalArgumentException(
                    "minSupportedCode must be between 0 and versionCode");
        }
    }

    private static String normalizeAudience(String audience) {
        if (audience == null || audience.isBlank()) {
            return null;
        }
        String normalized = audience.trim().toLowerCase(Locale.ROOT);
        if (!normalized.equals("admin") && !normalized.equals("all")) {
            throw new IllegalArgumentException("releaseAudience must be admin or all");
        }
        return normalized;
    }
}
