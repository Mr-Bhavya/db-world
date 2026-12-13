package com.db.dbworld.app.appupdate.service;

import com.db.dbworld.app.appupdate.entity.AppDeviceEntity;
import com.db.dbworld.app.appupdate.model.AppDeviceCheckIn;
import com.db.dbworld.app.appupdate.model.AppDeviceRow.UpdateStatus;
import com.db.dbworld.app.appupdate.model.AppVersionInfo;
import com.db.dbworld.app.appupdate.repository.AppDeviceRepository;
import com.db.dbworld.app.appupdate.service.AppDeviceService.RemindScope;
import com.db.dbworld.app.appupdate.service.AppUpdateService.Availability;
import com.db.dbworld.app.appupdate.service.AppUpdateService.Lookup;
import com.db.dbworld.core.push.PushDeviceTokenRepository;
import com.db.dbworld.core.push.PushService;
import com.db.dbworld.core.role.entity.RoleEntity;
import com.db.dbworld.core.role.enums.Role;
import com.db.dbworld.core.user.entity.UserEntity;
import com.db.dbworld.core.user.repository.UserRepository;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.extension.ExtendWith;
import org.mockito.Mock;
import org.mockito.junit.jupiter.MockitoExtension;

import java.time.Clock;
import java.time.Instant;
import java.time.ZoneOffset;
import java.util.Collection;
import java.util.List;
import java.util.Optional;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.anyCollection;
import static org.mockito.ArgumentMatchers.argThat;
import static org.mockito.ArgumentMatchers.eq;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;
import static org.mockito.Mockito.never;
import org.springframework.dao.DataIntegrityViolationException;

@ExtendWith(MockitoExtension.class)
class AppDeviceServiceTest {

    @Mock AppDeviceRepository deviceRepo;
    @Mock PushDeviceTokenRepository tokenRepo;
    @Mock UserRepository userRepo;
    @Mock AppUpdateService appUpdateService;
    @Mock AppReleaseHistoryService releaseHistory;
    @Mock LiveRolloutService liveRollout;
    @Mock PushService pushService;

    private static final Instant NOW = Instant.parse("2026-12-20T00:00:00Z");

    private AppDeviceService service() {
        return new AppDeviceService(deviceRepo, tokenRepo, userRepo, appUpdateService, releaseHistory,
                liveRollout, pushService, Clock.fixed(NOW, ZoneOffset.UTC));
    }

    private static AppVersionInfo latest(String audience) {
        return new AppVersionInfo(1000L, "3.2.0", "/api/app/download", false, 500L, "", 0L, audience, "");
    }

    @Test
    void statusOf_comparesAgainstLatestAndMinimum() {
        AppVersionInfo latest = latest("all");
        assertThat(AppDeviceService.statusOf(1000L, latest)).isEqualTo(UpdateStatus.LATEST);
        assertThat(AppDeviceService.statusOf(700L, latest)).isEqualTo(UpdateStatus.BEHIND);
        assertThat(AppDeviceService.statusOf(499L, latest)).isEqualTo(UpdateStatus.REQUIRED);
        assertThat(AppDeviceService.statusOf(null, latest)).isEqualTo(UpdateStatus.UNKNOWN);
        assertThat(AppDeviceService.statusOf(700L, null)).isEqualTo(UpdateStatus.UNKNOWN);
    }

    @Test
    void checkIn_reinstallRefreshesKnownDeviceAndPreservesFirstSeen() {
        String key = "a".repeat(64);
        AppDeviceEntity existing = device("old-install", 1L, 700L);
        Instant firstSeen = NOW.minusSeconds(86400);
        existing.setFirstSeenAt(firstSeen);
        existing.setDeviceKey(key);
        when(deviceRepo.findByDeviceKey(key)).thenReturn(Optional.of(existing));

        service().checkIn(2L, checkIn("new-install", key));

        verify(deviceRepo).saveAndFlush(existing);
        assertThat(existing.getInstallId()).isEqualTo("new-install");
        assertThat(existing.getFirstSeenAt()).isEqualTo(firstSeen);
        assertThat(existing.getUserId()).isEqualTo(2L);
        assertThat(existing.getLastSeenAt()).isEqualTo(NOW);
        assertThat(existing.getDeviceKey()).isEqualTo(key);
    }

    @Test
    void checkIn_bindsDeviceKeyToExistingInstallationWithoutGuessingFromModel() {
        String key = "b".repeat(64);
        AppDeviceEntity existing = device("existing-install", 1L, 700L);
        when(deviceRepo.findByInstallId("existing-install")).thenReturn(Optional.of(existing));

        service().checkIn(1L, checkIn("existing-install", key));

        verify(deviceRepo).saveAndFlush(existing);
        assertThat(existing.getDeviceKey()).isEqualTo(key);
    }

    @Test
    void checkIn_legacyClientRetainsKnownKey() {
        AppDeviceEntity existing = device("existing-install", 1L, 700L);
        existing.setDeviceKey("c".repeat(64));
        when(deviceRepo.findByInstallId("existing-install")).thenReturn(Optional.of(existing));

        service().checkIn(1L, checkIn("existing-install", null));

        assertThat(existing.getDeviceKey()).isEqualTo("c".repeat(64));
        verify(deviceRepo, never()).findByDeviceKey(any());
    }

    @Test
    void checkIn_reconcilesAnInstallationOnlyRowUsingTheExactScopedKey() {
        String key = "d".repeat(64);
        AppDeviceEntity known = device("old-install", 1L, 700L);
        known.setId(1L);
        known.setDeviceKey(key);
        AppDeviceEntity installation = device("new-install", 1L, 700L);
        installation.setId(2L);
        installation.setFirstSeenAt(NOW.minusSeconds(86400));
        when(deviceRepo.findByDeviceKey(key)).thenReturn(Optional.of(known));
        when(deviceRepo.findByInstallId("new-install")).thenReturn(Optional.of(installation));

        service().checkIn(1L, checkIn("new-install", key));

        verify(deviceRepo).delete(installation);
        verify(deviceRepo).flush();
        verify(deviceRepo).saveAndFlush(known);
        assertThat(known.getInstallId()).isEqualTo("new-install");
        assertThat(known.getFirstSeenAt()).isEqualTo(installation.getFirstSeenAt());
    }

    @Test
    void checkIn_doesNotSwallowUnrelatedIntegrityFailures() {
        when(deviceRepo.saveAndFlush(any())).thenThrow(new DataIntegrityViolationException("database failure"));
        assertThatThrownBy(() -> service().checkIn(1L, checkIn("new-install", null)))
                .isInstanceOf(DataIntegrityViolationException.class);
    }

    private static AppDeviceCheckIn checkIn(String installId, String key) {
        return new AppDeviceCheckIn(installId, "3.2", 1000L, null, null, "15", 35,
                "Phone", "Maker", "granted", null, key,
                null, null, null, null, null, null, null, null, null, null, null,
                null, null, null);
    }

    @Test
    void remindBehind_adminOnlyRelease_skipsNonAdminsButKeepsRequiredInstalls() {
        when(appUpdateService.lookup()).thenReturn(new Lookup(latest("admin"), "url", Availability.AVAILABLE));
        when(deviceRepo.findByLastSeenAtAfterOrderByLastSeenAtDesc(any(), any())).thenReturn(List.of(
                device("admin-behind", 1L, 700L),
                device("viewer-behind", 2L, 700L),
                device("viewer-required", 2L, 400L),
                device("current", 2L, 1000L)));
        List<UserEntity> users = List.of(user(1L, Role.ADMIN), user(2L, Role.VIEWER));
        when(userRepo.findAllById(anyCollection())).thenReturn(users);
        when(pushService.sendToInstalls(anyCollection(), any(), any(), any(), any())).thenReturn(2);

        var result = service().remind(RemindScope.BEHIND);

        assertThat(result.devices()).isEqualTo(2);
        verify(pushService).sendToInstalls(
                argThat((Collection<String> ids) -> ids.size() == 2
                        && ids.contains("admin-behind") && ids.contains("viewer-required")),
                eq("Update available"), any(), any(), eq("app-updates"));
    }

    @Test
    void remind_twiceWithinCooldown_isRejected() {
        when(appUpdateService.lookup()).thenReturn(new Lookup(latest("all"), "url", Availability.AVAILABLE));
        when(deviceRepo.findByLastSeenAtAfterOrderByLastSeenAtDesc(any(), any())).thenReturn(List.of());
        AppDeviceService service = service();

        service.remind(RemindScope.REQUIRED);

        assertThatThrownBy(() -> service.remind(RemindScope.REQUIRED))
                .isInstanceOf(IllegalStateException.class)
                .hasMessageContaining("just sent");
    }

    private static AppDeviceEntity device(String installId, Long userId, Long versionCode) {
        return AppDeviceEntity.builder().installId(installId).userId(userId).versionCode(versionCode)
                .firstSeenAt(NOW).lastSeenAt(NOW).build();
    }

    private static UserEntity user(long id, Role role) {
        UserEntity user = mock(UserEntity.class);
        RoleEntity roleEntity = mock(RoleEntity.class);
        when(user.getUserId()).thenReturn(id);
        when(user.getRole()).thenReturn(roleEntity);
        when(roleEntity.getName()).thenReturn(role);
        return user;
    }
}
