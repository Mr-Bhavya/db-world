package com.db.dbworld.app.appupdate.service;

import com.db.dbworld.app.admin.config.registry.ConfigKeys;
import com.db.dbworld.app.admin.config.service.SettingsService;
import com.db.dbworld.app.appupdate.entity.AppLiveBundleWithdrawalEntity;
import com.db.dbworld.app.appupdate.repository.AppLiveBundleWithdrawalRepository;
import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import lombok.extern.slf4j.Slf4j;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.stereotype.Service;

import java.io.IOException;
import java.net.URI;
import java.net.http.HttpClient;
import java.net.http.HttpRequest;
import java.net.http.HttpResponse;
import java.nio.charset.StandardCharsets;
import java.time.Duration;
import java.time.Instant;
import java.time.LocalDateTime;
import java.util.Base64;

/**
 * Staged rollout of Android live web bundles, plus a read of the currently published manifest
 * for the admin page.
 *
 * <p>The app asks {@code GET /api/app/live-rollout} before downloading a bundle and compares its
 * own bucket against the percentage. The bucket is computed on the device, so the server never
 * needs to know which devices are in the cohort.
 */
@Slf4j
@Service
public class LiveRolloutService {

    private static final Duration MANIFEST_TTL = Duration.ofMinutes(5);
    private static final ObjectMapper MAPPER = new ObjectMapper();

    public record Rollout(int percent, boolean paused, String withdrawnBundleId) {}

    /** What the signed manifest announces. Display only: the app verifies the signature itself. */
    public record PublishedBundle(long revision, String bundleId, String nativeFingerprint) {}

    public record Withdrawal(String bundleId, LocalDateTime withdrawnAt, String withdrawnBy) {}

    private final SettingsService settings;
    private final AppLiveBundleWithdrawalRepository withdrawals;
    private final AppReleaseEventService events;
    private final HttpClient http = HttpClient.newBuilder()
            .connectTimeout(Duration.ofSeconds(8))
            .followRedirects(HttpClient.Redirect.NORMAL)
            .build();

    @Value("${app.live-update.manifest-url:https://db-world.in/android-updates/latest.json}")
    private String manifestUrl;

    private volatile PublishedBundle cachedBundle;
    private volatile Instant bundleFetchedAt = Instant.EPOCH;

    public LiveRolloutService(SettingsService settings,
                              AppLiveBundleWithdrawalRepository withdrawals,
                              AppReleaseEventService events) {
        this.settings = settings;
        this.withdrawals = withdrawals;
        this.events = events;
    }

    public Rollout current() {
        long percent = settings.getLong(ConfigKeys.LIVE_UPDATE_ROLLOUT_PERCENT);
        PublishedBundle published = publishedBundle();
        String withdrawnBundleId = published == null || published.bundleId() == null
                ? null
                : withdrawals.existsById(published.bundleId()) ? published.bundleId() : null;
        return new Rollout((int) Math.max(0L, Math.min(100L, percent)),
                settings.getBoolean(ConfigKeys.LIVE_UPDATE_PAUSED),
                withdrawnBundleId);
    }

    public Withdrawal currentWithdrawal() {
        PublishedBundle published = publishedBundle();
        if (published == null || published.bundleId() == null) {
            return null;
        }
        return withdrawals.findById(published.bundleId())
                .map(entity -> new Withdrawal(
                        entity.getBundleId(), entity.getWithdrawnAt(), entity.getWithdrawnBy()))
                .orElse(null);
    }

    public Rollout update(Integer percent, Boolean paused, String updatedBy) {
        return update(percent, paused, updatedBy, null);
    }

    public Rollout update(Integer percent, Boolean paused, String updatedBy, String reason) {
        PublishedBundle published = publishedBundle();
        String target = published == null || published.bundleId() == null
                ? "live-rollout" : published.bundleId();
        if (percent != null) {
            if (percent < 0 || percent > 100) {
                throw new IllegalArgumentException("Rollout percentage must be between 0 and 100");
            }
            long before = currentPercent();
            settings.update(ConfigKeys.LIVE_UPDATE_ROLLOUT_PERCENT, String.valueOf(percent), updatedBy);
            events.record("ROLLOUT_PERCENT", updatedBy, reason, "LIVE_BUNDLE", target,
                    before, percent);
        }
        if (paused != null) {
            boolean before = settings.getBoolean(ConfigKeys.LIVE_UPDATE_PAUSED);
            settings.update(ConfigKeys.LIVE_UPDATE_PAUSED, String.valueOf(paused), updatedBy);
            events.record(paused ? "ROLLOUT_PAUSE" : "ROLLOUT_RESUME",
                    updatedBy, reason, "LIVE_BUNDLE", target, before, paused);
        }
        return current();
    }

    /** Records a durable withdrawal audit for the bundle currently advertised by the manifest. */
    public Withdrawal withdrawCurrent(String withdrawnBy) {
        return withdrawCurrent(null, withdrawnBy, null);
    }

    public Withdrawal withdrawCurrent(String requestedBundleId, String withdrawnBy, String reason) {
        PublishedBundle published = publishedBundle();
        if (published == null || published.bundleId() == null || published.bundleId().isBlank()) {
            throw new IllegalStateException("No live bundle is currently published");
        }
        if (requestedBundleId != null && !requestedBundleId.isBlank()
                && !requestedBundleId.equals(published.bundleId())) {
            throw new IllegalArgumentException(
                    "The requested bundle is no longer the current live bundle");
        }
        boolean wasWithdrawn = withdrawals.existsById(published.bundleId());
        String actor = withdrawnBy == null || withdrawnBy.isBlank() ? "admin" : withdrawnBy.trim();
        AppLiveBundleWithdrawalEntity entity = AppLiveBundleWithdrawalEntity.builder()
                .bundleId(published.bundleId())
                .withdrawnAt(LocalDateTime.now())
                .withdrawnBy(actor)
                .build();
        withdrawals.save(entity);
        Withdrawal withdrawal = new Withdrawal(
                entity.getBundleId(), entity.getWithdrawnAt(), entity.getWithdrawnBy());
        events.record("WITHDRAW", withdrawnBy, reason, "LIVE_BUNDLE",
                published.bundleId(), wasWithdrawn, withdrawal);
        return withdrawal;
    }

    private long currentPercent() {
        return Math.max(0L, Math.min(100L,
                settings.getLong(ConfigKeys.LIVE_UPDATE_ROLLOUT_PERCENT)));
    }

    /** The bundle currently published, or the last one seen when the manifest cannot be read. */
    public synchronized PublishedBundle publishedBundle() {
        Instant now = Instant.now();
        if (now.isBefore(bundleFetchedAt.plus(MANIFEST_TTL))) {
            return cachedBundle;
        }
        bundleFetchedAt = now;
        try {
            cachedBundle = fetchBundle();
        } catch (Exception e) {
            log.warn("Live update manifest lookup failed: {}", e.toString());
        }
        return cachedBundle;
    }

    private PublishedBundle fetchBundle() throws Exception {
        HttpRequest req = HttpRequest.newBuilder(URI.create(manifestUrl))
                .header("Cache-Control", "no-cache")
                .header("User-Agent", "db-world-backend")
                .timeout(Duration.ofSeconds(10))
                .GET()
                .build();
        HttpResponse<String> resp = http.send(req, HttpResponse.BodyHandlers.ofString());
        if (resp.statusCode() == 404) {
            return null;
        }
        if (resp.statusCode() != 200) {
            throw new IOException("Live update manifest returned " + resp.statusCode());
        }
        return parseEnvelope(MAPPER.readTree(resp.body()));
    }

    static PublishedBundle parseEnvelope(JsonNode envelope) throws IOException {
        String payload = envelope.path("payload").asText("");
        if (payload.isEmpty()) {
            return null;
        }
        JsonNode manifest = MAPPER.readTree(new String(Base64.getDecoder().decode(payload), StandardCharsets.UTF_8));
        return new PublishedBundle(manifest.path("revision").asLong(0L),
                manifest.path("bundleId").asText(null),
                manifest.path("nativeFingerprint").asText(null));
    }
}
