package com.db.dbworld.app.appupdate.service;

import com.db.dbworld.app.admin.config.registry.ConfigKeys;
import com.db.dbworld.app.admin.config.service.SettingsService;
import com.db.dbworld.app.appupdate.entity.AppLiveBundleWithdrawalEntity;
import com.db.dbworld.app.appupdate.repository.AppLiveBundleWithdrawalRepository;
import com.db.dbworld.app.appupdate.service.LiveRolloutService.PublishedBundle;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.extension.ExtendWith;
import org.mockito.ArgumentCaptor;
import org.mockito.Mock;
import org.mockito.junit.jupiter.MockitoExtension;
import org.springframework.test.util.ReflectionTestUtils;

import java.time.Instant;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;

@ExtendWith(MockitoExtension.class)
class LiveRolloutServiceTest {

    @Mock SettingsService settings;
    @Mock AppLiveBundleWithdrawalRepository withdrawals;
    @Mock AppReleaseEventService events;

    @Test
    void withdrawsTheCurrentBundleAndExposesItsIdToTheApp() {
        LiveRolloutService service = withCachedBundle("bundle-7");
        when(withdrawals.existsById("bundle-7")).thenReturn(true);
        when(settings.getLong(ConfigKeys.LIVE_UPDATE_ROLLOUT_PERCENT)).thenReturn(35L);
        when(settings.getBoolean(ConfigKeys.LIVE_UPDATE_PAUSED)).thenReturn(false);

        var audit = service.withdrawCurrent("bundle-7", "release-admin", "Bad startup regression");
        var rollout = service.current();

        assertThat(audit.bundleId()).isEqualTo("bundle-7");
        assertThat(audit.withdrawnBy()).isEqualTo("release-admin");
        assertThat(audit.withdrawnAt()).isNotNull();
        assertThat(rollout.withdrawnBundleId()).isEqualTo("bundle-7");
        ArgumentCaptor<AppLiveBundleWithdrawalEntity> saved = ArgumentCaptor.forClass(
                AppLiveBundleWithdrawalEntity.class);
        verify(withdrawals).save(saved.capture());
        assertThat(saved.getValue().getBundleId()).isEqualTo("bundle-7");
        assertThat(saved.getValue().getWithdrawnBy()).isEqualTo("release-admin");
        verify(events).record(
                org.mockito.ArgumentMatchers.eq("WITHDRAW"),
                org.mockito.ArgumentMatchers.eq("release-admin"),
                org.mockito.ArgumentMatchers.eq("Bad startup regression"),
                org.mockito.ArgumentMatchers.eq("LIVE_BUNDLE"),
                org.mockito.ArgumentMatchers.eq("bundle-7"),
                org.mockito.ArgumentMatchers.any(),
                org.mockito.ArgumentMatchers.any());
    }

    @Test
    void withdrawalRequiresAPublishedBundle() {
        LiveRolloutService service = withCachedBundle(null);

        assertThatThrownBy(() -> service.withdrawCurrent("admin"))
                .isInstanceOf(IllegalStateException.class)
                .hasMessageContaining("No live bundle");
    }

    @Test
    void rolloutPercentageAndPauseAreRecordedAsSeparateAuditEvents() {
        LiveRolloutService service = withCachedBundle("bundle-7");
        when(settings.getLong(ConfigKeys.LIVE_UPDATE_ROLLOUT_PERCENT)).thenReturn(20L);
        when(settings.getBoolean(ConfigKeys.LIVE_UPDATE_PAUSED)).thenReturn(false);

        service.update(35, true, "release-admin", "Canary limit");

        verify(settings).update(
                ConfigKeys.LIVE_UPDATE_ROLLOUT_PERCENT, "35", "release-admin");
        verify(settings).update(
                ConfigKeys.LIVE_UPDATE_PAUSED, "true", "release-admin");
        verify(events).record("ROLLOUT_PERCENT", "release-admin", "Canary limit",
                "LIVE_BUNDLE", "bundle-7", 20L, 35);
        verify(events).record("ROLLOUT_PAUSE", "release-admin", "Canary limit",
                "LIVE_BUNDLE", "bundle-7", false, true);
    }

    @Test
    void withdrawalRejectsAStaleBundleSelection() {
        LiveRolloutService service = withCachedBundle("bundle-current");

        assertThatThrownBy(() -> service.withdrawCurrent(
                "bundle-stale", "release-admin", "Wrong target"))
                .isInstanceOf(IllegalArgumentException.class)
                .hasMessageContaining("no longer the current");
    }

    private LiveRolloutService withCachedBundle(String bundleId) {
        LiveRolloutService service = new LiveRolloutService(settings, withdrawals, events);
        ReflectionTestUtils.setField(service, "cachedBundle",
                bundleId == null ? null : new PublishedBundle(7L, bundleId, "fingerprint"));
        ReflectionTestUtils.setField(service, "bundleFetchedAt", Instant.now());
        return service;
    }
}
