package com.db.dbworld.app.appupdate.service;

import com.db.dbworld.app.appupdate.entity.AppReleasePolicyEntity;
import com.db.dbworld.app.appupdate.model.AppVersionInfo;
import com.db.dbworld.app.appupdate.repository.AppReleasePolicyRepository;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.extension.ExtendWith;
import org.mockito.Mock;
import org.mockito.junit.jupiter.MockitoExtension;

import java.time.LocalDateTime;
import java.util.Optional;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;

@ExtendWith(MockitoExtension.class)
class AppReleasePolicyServiceTest {

    @Mock AppReleasePolicyRepository repository;
    @Mock AppReleaseEventService events;

    private static final AppVersionInfo MANIFEST = new AppVersionInfo(
            1000L, "3.0.0", "/api/app/download", false, 500L,
            "notes", 42L, "admin", "a".repeat(64));

    @Test
    void activePolicyOnlyOverridesTheConfiguredFields() {
        when(repository.findById(1000L)).thenReturn(Optional.of(
                policy(1000L, "all", 700L, true)));

        AppVersionInfo effective = service().effective(MANIFEST);

        assertThat(effective.releaseAudience()).isEqualTo("all");
        assertThat(effective.minSupportedCode()).isEqualTo(700L);
        assertThat(effective.versionName()).isEqualTo(MANIFEST.versionName());
        assertThat(effective.sha256()).isEqualTo(MANIFEST.sha256());
    }

    @Test
    void inactivePolicyRestoresTheImmutableManifest() {
        when(repository.findById(1000L)).thenReturn(Optional.of(
                policy(1000L, "all", 700L, false)));

        assertThat(service().effective(MANIFEST)).isSameAs(MANIFEST);
    }

    @Test
    void promoteAllPreservesMinimumAndAuditsActor() {
        AppReleasePolicyEntity existing = policy(1000L, "admin", 600L, true);
        when(repository.findById(1000L)).thenReturn(Optional.of(existing));
        when(repository.save(any())).thenAnswer(invocation -> invocation.getArgument(0));

        var result = service().promote(1000L, "release-admin");

        assertThat(result.releaseAudience()).isEqualTo("all");
        assertThat(result.minSupportedCode()).isEqualTo(600L);
        assertThat(result.action()).isEqualTo("PROMOTE");
        assertThat(result.createdBy()).isEqualTo("creator");
        assertThat(result.updatedBy()).isEqualTo("release-admin");
        verify(events).record(
                org.mockito.ArgumentMatchers.eq("PROMOTE"),
                org.mockito.ArgumentMatchers.eq("release-admin"),
                org.mockito.ArgumentMatchers.isNull(),
                org.mockito.ArgumentMatchers.eq("APK_RELEASE"),
                org.mockito.ArgumentMatchers.eq("1000"),
                org.mockito.ArgumentMatchers.any(),
                org.mockito.ArgumentMatchers.any());
    }

    @Test
    void restrictAndRestoreRemainAuditable() {
        AppReleasePolicyEntity existing = policy(1000L, "all", 600L, true);
        when(repository.findById(1000L)).thenReturn(Optional.of(existing));
        when(repository.save(any())).thenAnswer(invocation -> invocation.getArgument(0));
        AppReleasePolicyService service = service();

        assertThat(service.restrict(1000L, "admin-a").releaseAudience()).isEqualTo("admin");
        var restored = service.restore(1000L, "admin-b");

        assertThat(restored.active()).isFalse();
        assertThat(restored.releaseAudience()).isNull();
        assertThat(restored.minSupportedCode()).isNull();
        assertThat(restored.action()).isEqualTo("RESTORE");
        assertThat(restored.updatedBy()).isEqualTo("admin-b");
    }

    @Test
    void invalidRuntimePolicyIsRejected() {
        AppReleasePolicyService service = service();

        assertThatThrownBy(() -> service.update(1000L, "staff", 500L, "admin"))
                .isInstanceOf(IllegalArgumentException.class)
                .hasMessageContaining("admin or all");
        assertThatThrownBy(() -> service.update(1000L, null, 1001L, "admin"))
                .isInstanceOf(IllegalArgumentException.class)
                .hasMessageContaining("between 0 and versionCode");
        assertThatThrownBy(() -> service.update(1000L, null, null, "admin"))
                .isInstanceOf(IllegalArgumentException.class)
                .hasMessageContaining("At least one");
    }

    private AppReleasePolicyService service() {
        return new AppReleasePolicyService(repository, events);
    }

    private static AppReleasePolicyEntity policy(long versionCode, String audience, long minimum,
                                                 boolean active) {
        LocalDateTime timestamp = LocalDateTime.parse("2026-12-13T10:00:00");
        return AppReleasePolicyEntity.builder()
                .versionCode(versionCode)
                .releaseAudience(audience)
                .minSupportedCode(minimum)
                .active(active)
                .auditAction("UPDATE")
                .createdAt(timestamp)
                .createdBy("creator")
                .updatedAt(timestamp)
                .updatedBy("creator")
                .build();
    }
}
