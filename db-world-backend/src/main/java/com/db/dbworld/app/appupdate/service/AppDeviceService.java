package com.db.dbworld.app.appupdate.service;

import com.db.dbworld.app.appupdate.entity.AppDeviceEntity;
import com.db.dbworld.app.appupdate.entity.AppDeviceEventEntity;
import com.db.dbworld.app.appupdate.model.AppDeviceCheckIn;
import com.db.dbworld.app.appupdate.model.AppDeviceRow;
import com.db.dbworld.app.appupdate.model.AppDeviceRow.UpdateStatus;
import com.db.dbworld.app.appupdate.model.AppDeviceDetail;
import com.db.dbworld.app.appupdate.model.AppDeviceEvent;
import com.db.dbworld.app.appupdate.model.AppDeviceDiagnostics;
import com.db.dbworld.app.appupdate.model.AppDeviceSummary;
import com.db.dbworld.app.appupdate.model.AppDeviceSummary.BundleCount;
import com.db.dbworld.app.appupdate.model.AppDeviceSummary.LatestRelease;
import com.db.dbworld.app.appupdate.model.AppDeviceSummary.VersionCount;
import com.db.dbworld.app.appupdate.model.AppVersionInfo;
import com.db.dbworld.app.appupdate.repository.AppDeviceRepository;
import com.db.dbworld.app.appupdate.repository.AppDeviceEventRepository;
import com.db.dbworld.app.appupdate.service.AppReleaseHistoryService.Lag;
import com.db.dbworld.app.appupdate.service.AppReleaseHistoryService.Release;
import com.db.dbworld.app.appupdate.service.LiveRolloutService.PublishedBundle;
import com.db.dbworld.core.push.PushDeviceTokenEntity;
import com.db.dbworld.core.push.PushDeviceTokenRepository;
import com.db.dbworld.core.push.PushService;
import com.db.dbworld.core.role.enums.Role;
import com.db.dbworld.core.user.entity.UserEntity;
import com.db.dbworld.core.user.repository.UserRepository;
import lombok.extern.log4j.Log4j2;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.data.domain.PageRequest;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import java.time.Clock;
import java.time.Duration;
import java.time.Instant;
import java.util.*;
import java.util.function.Function;
import java.util.stream.Collectors;

/**
 * Records Android installs as they check in and summarises version adoption for admins.
 */
@Log4j2
@Service
public class AppDeviceService {

    /** Installs seen within this window count as active on the summary and can be reminded. */
    public static final int ACTIVE_DAYS = 30;
    /** The device table covers a longer window so recently lapsed installs stay visible. */
    static final int LISTED_DAYS = 90;
    static final int MAX_DEVICES = 1000;
    static final Duration REMIND_COOLDOWN = Duration.ofMinutes(15);
    static final String UPDATE_CHANNEL = "app-updates";

    /** Which installs an update reminder goes to. */
    public enum RemindScope {
        /** Every install older than the latest release (respecting an admin-only release). */
        BEHIND,
        /** Only installs below the minimum supported version. */
        REQUIRED
    }

    public record RemindResult(int devices, int pushTokens) {}

    private final AppDeviceRepository deviceRepo;
    private final PushDeviceTokenRepository tokenRepo;
    private final UserRepository userRepo;
    private final AppUpdateService appUpdateService;
    private final AppReleaseHistoryService releaseHistory;
    private final LiveRolloutService liveRollout;
    private final PushService pushService;
    private final AppDeviceEventRepository eventRepo;
    private final Clock clock;
    private final Map<RemindScope, Instant> lastReminder = new EnumMap<>(RemindScope.class);

    @Autowired
    public AppDeviceService(AppDeviceRepository deviceRepo, PushDeviceTokenRepository tokenRepo,
                            UserRepository userRepo, AppUpdateService appUpdateService,
                            AppReleaseHistoryService releaseHistory, LiveRolloutService liveRollout,
                            PushService pushService, AppDeviceEventRepository eventRepo) {
        this(deviceRepo, tokenRepo, userRepo, appUpdateService, releaseHistory, liveRollout, pushService,
                eventRepo, Clock.systemUTC());
    }

    AppDeviceService(AppDeviceRepository deviceRepo, PushDeviceTokenRepository tokenRepo,
                     UserRepository userRepo, AppUpdateService appUpdateService,
                     AppReleaseHistoryService releaseHistory, LiveRolloutService liveRollout,
                     PushService pushService, Clock clock) {
        this(deviceRepo, tokenRepo, userRepo, appUpdateService, releaseHistory, liveRollout, pushService,
                null, clock);
    }

    AppDeviceService(AppDeviceRepository deviceRepo, PushDeviceTokenRepository tokenRepo,
                     UserRepository userRepo, AppUpdateService appUpdateService,
                     AppReleaseHistoryService releaseHistory, LiveRolloutService liveRollout,
                     PushService pushService, AppDeviceEventRepository eventRepo, Clock clock) {
        this.deviceRepo = deviceRepo;
        this.tokenRepo = tokenRepo;
        this.userRepo = userRepo;
        this.appUpdateService = appUpdateService;
        this.releaseHistory = releaseHistory;
        this.liveRollout = liveRollout;
        this.pushService = pushService;
        this.eventRepo = eventRepo;
        this.clock = clock;
    }

    /**
     * Upserts the device's latest state, preserving its row across reinstalls when an app-scoped
     * key is available. Legacy clients remain installation-based; the signed-in user may change.
     * Reconciles an installation-only row with a previously known device atomically. Concurrent
     * first inserts are protected by unique constraints and can retry on the next client check-in.
     */
    @Transactional
    public void checkIn(Long userId, AppDeviceCheckIn in) {
        Instant now = clock.instant();
        String installId = in.installId().trim();
        String deviceKey = blankToNull(in.deviceKey());
        AppDeviceEntity before = null;
        Optional<AppDeviceEntity> installation = deviceRepo.findByInstallId(installId);
        AppDeviceEntity device = (deviceKey == null ? Optional.<AppDeviceEntity>empty()
                : deviceRepo.findByDeviceKey(deviceKey)).or(() -> installation).orElseGet(() ->
                AppDeviceEntity.builder().installId(installId).firstSeenAt(now).build());
        if (device.getId() != null) {
            before = device.toBuilder().build();
        }
        installation.filter(row -> !Objects.equals(row.getId(), device.getId())).ifPresent(duplicate -> {
            if (duplicate.getDeviceKey() != null && !duplicate.getDeviceKey().equals(deviceKey)) {
                throw new IllegalArgumentException("The installation has a conflicting device identity");
            }
            if (duplicate.getFirstSeenAt().isBefore(device.getFirstSeenAt())) {
                device.setFirstSeenAt(duplicate.getFirstSeenAt());
            }
            deviceRepo.delete(duplicate);
            deviceRepo.flush();
        });
        device.setInstallId(installId);
        if (deviceKey != null) device.setDeviceKey(deviceKey);
        device.setUserId(userId);
        device.setPlatform("android");
        device.setVersionName(blankToNull(in.versionName()));
        device.setVersionCode(in.versionCode());
        device.setBundleId(blankToNull(in.bundleId()));
        device.setNativeFingerprint(blankToNull(in.nativeFingerprint()));
        device.setOsVersion(blankToNull(in.osVersion()));
        device.setSdkInt(in.sdkInt());
        device.setDeviceModel(blankToNull(in.deviceModel()));
        device.setManufacturer(blankToNull(in.manufacturer()));
        device.setPushPermission(blankToNull(in.pushPermission()));
        if (in.rollbackBundleId() != null && !in.rollbackBundleId().isBlank()) {
            device.setRollbackBundleId(in.rollbackBundleId().trim());
        }
        device.setFrontendSource(blankToNull(in.frontendSource()));
        device.setNextBundleId(blankToNull(in.nextBundleId()));
        device.setDownloadedBundleIds(joinIds(in.downloadedBundleIds()));
        device.setBlockedBundleIds(joinIds(in.blockedBundleIds()));
        device.setWebViewVersion(blankToNull(in.webViewVersion()));
        device.setWebViewPackage(blankToNull(in.webViewPackage()));
        device.setInstallPermission(blankToNull(in.installPermission()));
        device.setNotificationsEnabled(in.notificationsEnabled());
        if (in.notificationChannels() != null) {
            device.setNotificationActive(blankToNull(in.notificationChannels().active()));
            device.setNotificationCompleted(blankToNull(in.notificationChannels().completed()));
            device.setNotificationFailed(blankToNull(in.notificationChannels().failed()));
        }
        device.setBatterySaver(in.batterySaver());
        device.setBackgroundRestricted(in.backgroundRestricted());
        device.setFreeStorageBytes(in.freeStorageBytes());
        device.setLastUpdateError(blankToNull(in.lastUpdateError()));
        device.setLastUpdateErrorAt(in.lastUpdateErrorAt() == null ? null
                : Instant.ofEpochMilli(in.lastUpdateErrorAt()));
        device.setLastSeenAt(now);
        deviceRepo.saveAndFlush(device);
        recordEvent(before, device, now);
    }

    @Transactional(readOnly = true)
    public AppDeviceDetail detail(String installId) {
        AppDeviceRow row = rows(List.of(deviceRepo.findByInstallId(installId)
                .orElseThrow(() -> new NoSuchElementException("Device not found")))).get(0);
        return new AppDeviceDetail(row, eventRepo == null ? List.of() : eventRepo
                .findByInstallIdOrderByOccurredAtDesc(installId, PageRequest.of(0, 100)).stream()
                .map(event -> new AppDeviceEvent(event.getId(), event.getInstallId(), event.getEventType(),
                        event.getVersionName(), event.getVersionCode(), event.getBundleId(),
                        event.getNextBundleId(), event.getRollbackBundleId(), event.getPushPermission(),
                        event.getDetail(), event.getOccurredAt()))
                .toList());
    }

    @Transactional(readOnly = true)
    public AppDeviceDiagnostics diagnostics() {
        Instant since = clock.instant().minus(Duration.ofDays(LISTED_DAYS));
        List<AppDeviceEntity> devices = deviceRepo.findByLastSeenAtAfterOrderByLastSeenAtDesc(
                since, PageRequest.of(0, MAX_DEVICES));
        Instant activeSince = clock.instant().minus(Duration.ofDays(ACTIVE_DAYS));
        long active = devices.stream().filter(d -> d.getLastSeenAt().isAfter(activeSince)).count();
        return new AppDeviceDiagnostics(
                "AVAILABLE", clock.instant(), active, devices.size() - active,
                devices.stream().filter(d -> d.getWebViewVersion() == null).count(),
                devices.stream().filter(d -> Boolean.TRUE.equals(d.getBackgroundRestricted())).count(),
                devices.stream().filter(d -> Boolean.TRUE.equals(d.getBatterySaver())).count(),
                devices.stream().filter(d -> "denied".equals(d.getInstallPermission())).count(),
                devices.stream().filter(d -> Boolean.FALSE.equals(d.getNotificationsEnabled())).count(),
                devices.stream().filter(d -> d.getLastUpdateError() != null).count(),
                devices.stream().filter(d -> d.getRollbackBundleId() != null).count(),
                null);
    }

    @Transactional(readOnly = true)
    public List<AppDeviceRow> list() {
        return rows(devicesSince(LISTED_DAYS));
    }

    @Transactional(readOnly = true)
    public AppDeviceSummary summary() {
        AppVersionInfo latest = appUpdateService.lookup().info();
        List<Release> releases = releaseHistory.releases();
        List<AppDeviceRow> active = rows(devicesSince(ACTIVE_DAYS));
        PublishedBundle published = liveRollout.publishedBundle();

        Map<UpdateStatus, Long> byStatus = active.stream()
                .collect(Collectors.groupingBy(AppDeviceRow::status, Collectors.counting()));

        Map<String, List<AppDeviceRow>> byVersion = active.stream()
                .collect(Collectors.groupingBy(r -> r.versionName() == null ? "Unknown" : r.versionName()));
        List<VersionCount> versions = byVersion.entrySet().stream()
                .map(e -> new VersionCount(e.getKey(), e.getValue().size(), e.getValue().get(0).releasesBehind()))
                .sorted(Comparator.comparing(VersionCount::releasesBehind, Comparator.nullsLast(Comparator.naturalOrder()))
                        .thenComparing(VersionCount::devices, Comparator.reverseOrder()))
                .toList();

        String publishedId = published == null ? null : published.bundleId();
        List<BundleCount> bundles = active.stream()
                .filter(r -> r.bundleId() != null)
                .collect(Collectors.groupingBy(AppDeviceRow::bundleId, Collectors.counting()))
                .entrySet().stream()
                .map(e -> new BundleCount(e.getKey(), e.getValue().intValue(), e.getKey().equals(publishedId)))
                .sorted(Comparator.comparing(BundleCount::devices).reversed())
                .toList();

        LatestRelease latestRelease = latest == null ? null : new LatestRelease(latest.versionName(),
                latest.versionCode(), latest.minSupportedCode(), latest.releaseAudience(),
                latest.mandatory(), latest.sizeBytes(), latest.sha256(), latest.changelog(), latest.apkUrl(),
                releases.isEmpty() ? null : releases.get(0).publishedAt());

        return new AppDeviceSummary(
                latestRelease,
                ACTIVE_DAYS,
                active.size(),
                count(byStatus, UpdateStatus.LATEST),
                count(byStatus, UpdateStatus.BEHIND),
                count(byStatus, UpdateStatus.REQUIRED),
                count(byStatus, UpdateStatus.UNKNOWN),
                (int) active.stream().filter(r -> r.pushReachable() && isOutdated(r.status())).count(),
                (int) active.stream().filter(r -> r.rollbackBundleId() != null).count(),
                (int) active.stream().filter(AppDeviceRow::onPublishedBundle).count(),
                versions,
                bundles,
                liveRollout.current(),
                published);
    }

    /**
     * Pushes an update reminder to outdated installs that can receive one. A short cooldown per
     * scope stops a double tap, or two admins, from notifying the same people twice.
     */
    public RemindResult remind(RemindScope scope) {
        AppVersionInfo latest = appUpdateService.lookup().info();
        if (latest == null) {
            throw new IllegalStateException("The latest release is not known yet. Try again in a minute.");
        }
        Instant now = clock.instant();
        synchronized (lastReminder) {
            Instant last = lastReminder.get(scope);
            if (last != null && now.isBefore(last.plus(REMIND_COOLDOWN))) {
                long minutes = Math.max(1, Duration.between(now, last.plus(REMIND_COOLDOWN)).toMinutes());
                throw new IllegalStateException("A reminder was just sent. Try again in " + minutes + " min.");
            }
            lastReminder.put(scope, now);
        }

        boolean adminOnlyRelease = "admin".equalsIgnoreCase(latest.releaseAudience());
        List<AppDeviceEntity> active = devicesSince(ACTIVE_DAYS);
        Set<Long> adminIds = adminOnlyRelease && scope == RemindScope.BEHIND ? adminIds(active) : Set.of();
        List<String> installs = active.stream()
                .filter(d -> {
                    UpdateStatus status = statusOf(d.getVersionCode(), latest);
                    if (scope == RemindScope.REQUIRED) {
                        return status == UpdateStatus.REQUIRED;
                    }
                    // The app only offers an admin-only release to admins, unless the install is
                    // below the minimum and must update anyway.
                    return status == UpdateStatus.REQUIRED
                            || (status == UpdateStatus.BEHIND && (!adminOnlyRelease || adminIds.contains(d.getUserId())));
                })
                .map(AppDeviceEntity::getInstallId)
                .toList();
        if (installs.isEmpty()) {
            return new RemindResult(0, 0);
        }

        String version = latest.versionName();
        String title = scope == RemindScope.REQUIRED ? "Update required" : "Update available";
        String body = scope == RemindScope.REQUIRED
                ? "This version of DB World is no longer supported. Open the app to install " + version + "."
                : "DB World " + version + " is ready. Open the app to install it.";
        int tokens = pushService.sendToInstalls(installs, title, body,
                Map.of("kind", "app-update", "entity", version, "link", "/"), UPDATE_CHANNEL);
        log.info("Update reminder ({}) for {}: {} install(s), {} push token(s)", scope, version, installs.size(), tokens);
        return new RemindResult(installs.size(), tokens);
    }

    static UpdateStatus statusOf(Long versionCode, AppVersionInfo latest) {
        if (latest == null || versionCode == null || versionCode <= 0) {
            return UpdateStatus.UNKNOWN;
        }
        if (latest.minSupportedCode() > 0 && versionCode < latest.minSupportedCode()) {
            return UpdateStatus.REQUIRED;
        }
        return versionCode >= latest.versionCode() ? UpdateStatus.LATEST : UpdateStatus.BEHIND;
    }

    private static boolean isOutdated(UpdateStatus status) {
        return status == UpdateStatus.BEHIND || status == UpdateStatus.REQUIRED;
    }

    private List<AppDeviceEntity> devicesSince(int days) {
        Instant since = clock.instant().minus(Duration.ofDays(days));
        return deviceRepo.findByLastSeenAtAfterOrderByLastSeenAtDesc(since, PageRequest.of(0, MAX_DEVICES));
    }

    private List<AppDeviceRow> rows(List<AppDeviceEntity> devices) {
        if (devices.isEmpty()) {
            return List.of();
        }
        AppVersionInfo latest = appUpdateService.lookup().info();
        PublishedBundle published = liveRollout.publishedBundle();
        Map<Long, UserEntity> users = users(devices);
        Set<String> reachable = tokenRepo.findByInstallIdIn(
                        devices.stream().map(AppDeviceEntity::getInstallId).toList()).stream()
                .map(PushDeviceTokenEntity::getInstallId)
                .collect(Collectors.toSet());
        Map<String, Lag> lagCache = new HashMap<>();

        List<AppDeviceRow> out = new ArrayList<>(devices.size());
        for (AppDeviceEntity d : devices) {
            UserEntity user = d.getUserId() == null ? null : users.get(d.getUserId());
            UpdateStatus status = statusOf(d.getVersionCode(), latest);
            Lag lag = status == UpdateStatus.LATEST ? new Lag(0, 0L)
                    : lagCache.computeIfAbsent(String.valueOf(d.getVersionName()), releaseHistory::lagOf);
            out.add(new AppDeviceRow(
                    d.getInstallId(),
                    d.getUserId(),
                    user == null ? null : displayName(user),
                    user == null ? null : user.getEmail(),
                    d.getVersionName(),
                    d.getVersionCode(),
                    status,
                    lag.releasesBehind(),
                    lag.daysBehind(),
                    d.getBundleId(),
                    published != null && d.getBundleId() != null && d.getBundleId().equals(published.bundleId()),
                    d.getRollbackBundleId(),
                    d.getOsVersion(),
                    d.getSdkInt(),
                    d.getDeviceModel(),
                    d.getManufacturer(),
                    d.getPushPermission(),
                    reachable.contains(d.getInstallId()),
                    d.getFrontendSource(),
                    d.getNextBundleId(),
                    splitIds(d.getDownloadedBundleIds()),
                    splitIds(d.getBlockedBundleIds()),
                    d.getWebViewVersion(),
                    d.getWebViewPackage(),
                    d.getInstallPermission(),
                    d.getNotificationsEnabled(),
                    d.getNotificationActive(),
                    d.getNotificationCompleted(),
                    d.getNotificationFailed(),
                    d.getBatterySaver(),
                    d.getBackgroundRestricted(),
                    d.getFreeStorageBytes(),
                    d.getLastUpdateError(),
                    d.getLastUpdateErrorAt(),
                    d.getFirstSeenAt(),
                    d.getLastSeenAt()));
        }
        return out;
    }

    private Map<Long, UserEntity> users(List<AppDeviceEntity> devices) {
        Set<Long> ids = devices.stream().map(AppDeviceEntity::getUserId).filter(Objects::nonNull)
                .collect(Collectors.toSet());
        return ids.isEmpty() ? Map.of() : userRepo.findAllById(ids).stream()
                .collect(Collectors.toMap(UserEntity::getUserId, Function.identity()));
    }

    private Set<Long> adminIds(List<AppDeviceEntity> devices) {
        return users(devices).values().stream()
                .filter(u -> u.getRole() != null
                        && (u.getRole().getName() == Role.ADMIN || u.getRole().getName() == Role.OWNER))
                .map(UserEntity::getUserId)
                .collect(Collectors.toSet());
    }

    private static String displayName(UserEntity user) {
        String name = ((user.getFirstName() == null ? "" : user.getFirstName()) + " "
                + (user.getLastName() == null ? "" : user.getLastName())).trim();
        return name.isEmpty() ? user.getEmail() : name;
    }

    private static int count(Map<UpdateStatus, Long> byStatus, UpdateStatus status) {
        return byStatus.getOrDefault(status, 0L).intValue();
    }

    private static String blankToNull(String value) {
        return value == null || value.isBlank() ? null : value.trim();
    }

    private void recordEvent(AppDeviceEntity before, AppDeviceEntity after, Instant now) {
        if (eventRepo == null) return;
        String type = before == null ? "FIRST_SEEN" : changedEventType(before, after);
        if (type == null) return;
        String detail = switch (type) {
            case "VERSION_CHANGED" -> "APK version changed";
            case "BUNDLE_CHANGED" -> "Live bundle state changed";
            case "ROLLBACK" -> "Live bundle rolled back";
            case "DIAGNOSTIC_CHANGED" -> "Permission or device health changed";
            case "UPDATE_ERROR" -> "APK update reported an error";
            default -> "Device first check-in";
        };
        eventRepo.save(AppDeviceEventEntity.builder()
                .installId(after.getInstallId()).eventType(type)
                .versionName(after.getVersionName()).versionCode(after.getVersionCode())
                .bundleId(after.getBundleId()).nextBundleId(after.getNextBundleId())
                .rollbackBundleId(after.getRollbackBundleId())
                .pushPermission(after.getPushPermission()).detail(detail).occurredAt(now).build());
    }

    private static String changedEventType(AppDeviceEntity before, AppDeviceEntity after) {
        if (!Objects.equals(before.getRollbackBundleId(), after.getRollbackBundleId())
                && after.getRollbackBundleId() != null) return "ROLLBACK";
        if (!Objects.equals(before.getLastUpdateError(), after.getLastUpdateError())
                && after.getLastUpdateError() != null) return "UPDATE_ERROR";
        if (!Objects.equals(before.getVersionCode(), after.getVersionCode())
                || !Objects.equals(before.getVersionName(), after.getVersionName())) return "VERSION_CHANGED";
        if (!Objects.equals(before.getBundleId(), after.getBundleId())
                || !Objects.equals(before.getNextBundleId(), after.getNextBundleId())
                || !Objects.equals(before.getFrontendSource(), after.getFrontendSource())) return "BUNDLE_CHANGED";
        if (!Objects.equals(before.getPushPermission(), after.getPushPermission())
                || !Objects.equals(before.getNotificationsEnabled(), after.getNotificationsEnabled())
                || !Objects.equals(before.getInstallPermission(), after.getInstallPermission())
                || !Objects.equals(before.getBatterySaver(), after.getBatterySaver())
                || !Objects.equals(before.getBackgroundRestricted(), after.getBackgroundRestricted())) return "DIAGNOSTIC_CHANGED";
        return null;
    }

    private static String joinIds(List<String> ids) {
        if (ids == null) return null;
        return ids.stream().filter(Objects::nonNull).map(String::trim)
                .filter(id -> !id.isEmpty()).distinct().collect(Collectors.joining("\n"));
    }

    private static List<String> splitIds(String ids) {
        if (ids == null || ids.isBlank()) return List.of();
        return Arrays.stream(ids.split("\\n")).filter(id -> !id.isBlank()).toList();
    }
}
