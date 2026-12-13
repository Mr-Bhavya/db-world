package com.db.dbworld.app.appupdate.service;

import com.db.dbworld.app.appupdate.model.AppVersionInfo;
import com.db.dbworld.app.admin.config.registry.ConfigKeys;
import com.db.dbworld.app.admin.config.service.SettingsService;
import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import jakarta.annotation.PostConstruct;
import lombok.extern.slf4j.Slf4j;
import org.springframework.stereotype.Service;

import java.io.IOException;
import java.net.URI;
import java.net.http.HttpClient;
import java.net.http.HttpRequest;
import java.net.http.HttpResponse;
import java.time.Duration;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.concurrent.atomic.AtomicBoolean;

/**
 * Resolves one authoritative {@code version.json} for the Android updater. Production points
 * this at the CDN; GitHub Releases retain the same file as an auditable fallback source. The app
 * still calls the stable backend endpoints and never checks both providers itself.
 */
@Slf4j
@Service
public class AppUpdateService {

    /** Stable relative path retained for every installed app version. */
    public static final String DOWNLOAD_PATH = "/api/app/download";
    private static final long CACHE_TTL_MS = 5 * 60 * 1000L;

    // Self-contained mapper — the app context doesn't expose an ObjectMapper bean.
    private static final ObjectMapper MAPPER = new ObjectMapper();
    private static final String DEFAULT_MANIFEST_URL = "https://cdn.db-world.in/version.json";

    private final SettingsService settings;
    private final AppReleasePolicyService releasePolicy;
    private volatile String activeManifestUrl;

    private final HttpClient http = HttpClient.newBuilder()
            .connectTimeout(Duration.ofSeconds(8))
            .followRedirects(HttpClient.Redirect.NORMAL)
            .build();

    /** Cached lookup: what the app sees plus the immutable APK download target. */
    private record Snapshot(AppVersionInfo info, String apkUrl) {}

    /**
     * Whether we can answer yet, and if not, why not.
     *
     * <p>These were previously indistinguishable: both produced a bare 404, so the updater
     * read "the backend restarted two seconds ago" as "no build has ever been published" and
     * silently skipped the update. Worse, a 404 with no cache headers is something browsers
     * will happily cache, turning a few-second window into a persistent failure on that
     * device.
     */
    public enum Availability {
        /** No lookup has succeeded yet. Ask again shortly. */
        WARMING,
        /** The configured manifest was read and contains a build. */
        AVAILABLE,
        /** The configured manifest endpoint reported that no release exists. */
        EMPTY
    }

    /** One consistent read of the cache, so the release and the reason can never disagree. */
    public record Lookup(AppVersionInfo info, String apkUrl, Availability availability) {}

    private volatile Snapshot cached;
    private volatile long nextFetchAt;

    /**
     * Set only once the manifest endpoint actually answered and had nothing for us. A failure or
     * a rate-limit response must never land here — "we could not ask" is not the same claim as
     * "there is no release", and reporting the second when we mean the first is what made the
     * updater skip a published build.
     */
    private volatile boolean confirmedEmpty;

    /** Guards a single in-flight background refresh. */
    private final AtomicBoolean refreshing = new AtomicBoolean(false);
    private final ExecutorService refreshExec = Executors.newSingleThreadExecutor(r -> {
        Thread t = new Thread(r, "app-update-refresh");
        t.setDaemon(true);
        return t;
    });

    public AppUpdateService(SettingsService settings, AppReleasePolicyService releasePolicy) {
        this.settings = settings;
        this.releasePolicy = releasePolicy;
    }

    /** Warm the cache at startup (in the background) so the first real request is instant. */
    @PostConstruct
    void warm() {
        snapshot();
    }

    /** @return latest build metadata (with a relative apkUrl), or {@code null}. */
    public AppVersionInfo getLatest() {
        Snapshot s = snapshot();
        return s == null ? null : releasePolicy.effective(s.info());
    }

    /** @return the APK URL the {@code /api/app/download} redirect points at, or {@code null}. */
    public String getLatestApkUrl() {
        Snapshot s = snapshot();
        return s == null ? null : s.apkUrl();
    }

    /**
     * The release and the reason it might be missing, resolved in one read.
     *
     * <p>Deliberately a single call: asking for the APK and then separately asking why it was
     * absent lets a refresh land between the two and report a state that was never true.
     */
    public Lookup lookup() {
        Snapshot s = snapshot();
        if (s != null) {
            return new Lookup(releasePolicy.effective(s.info()), s.apkUrl(), Availability.AVAILABLE);
        }
        return new Lookup(null, null, confirmedEmpty ? Availability.EMPTY : Availability.WARMING);
    }

    private synchronized Snapshot snapshot() {
        long now = System.currentTimeMillis();
        String manifestUrl = configuredManifestUrl();
        if (!java.util.Objects.equals(activeManifestUrl, manifestUrl)) {
            activeManifestUrl = manifestUrl;
            cached = null;
            confirmedEmpty = false;
            nextFetchAt = 0;
        }
        final String requestedManifestUrl = manifestUrl;
        // Never block the request thread on the manifest round-trip.
        if (now >= nextFetchAt && refreshing.compareAndSet(false, true)) {
            // Back off for the full TTL immediately, success OR failure — otherwise a
            // failing fetch leaves the window "expired" and every request re-triggers.
            nextFetchAt = now + CACHE_TTL_MS;
            refreshExec.submit(() -> {
                try {
                    Snapshot s = fetchManifest(requestedManifestUrl);
                    if (java.util.Objects.equals(activeManifestUrl, requestedManifestUrl)) {
                        if (s != null) {
                            cached = s;
                            confirmedEmpty = false;
                        } else {
                            confirmedEmpty = true;
                        }
                    }
                } catch (Exception e) {
                    // Deliberately does NOT set confirmedEmpty: we failed to ask, which tells
                    // us nothing about whether a release exists.
                    log.warn("APK manifest lookup failed: {}; keeping last cached value", e.toString());
                } finally {
                    refreshing.set(false);
                }
            });
        }
        return cached; // may be null (never published, or first lookup hasn't completed yet)
    }

    private String configuredManifestUrl() {
        String configured = settings.getString(ConfigKeys.APK_MANIFEST_URL);
        return configured == null || configured.isBlank() ? DEFAULT_MANIFEST_URL : configured.trim();
    }

    private Snapshot fetchManifest(String manifestUrl) throws Exception {
        JsonNode n = getJson(manifestUrl);
        if (n == null) {
            return null;
        }
        long versionCode = n.path("versionCode").asLong(0L);
        String apkReference = n.path("apkUrl").asText("").trim();
        URI parsedApk = resolveApkUrl(manifestUrl, apkReference);
        if (versionCode <= 0) {
            throw new IOException("APK manifest contains an invalid version or download URL");
        }
        String sha256 = n.path("sha256").asText("").trim().toLowerCase(java.util.Locale.ROOT);
        if (!sha256.isEmpty() && !sha256.matches("[a-f0-9]{64}")) {
            throw new IOException("APK manifest contains an invalid SHA-256 checksum");
        }

        AppVersionInfo info = new AppVersionInfo(
                versionCode,
                n.path("versionName").asText(""),
                DOWNLOAD_PATH,   // relative — resolved by the app against its API base (old + new builds)
                n.path("mandatory").asBoolean(false),
                n.path("minSupportedCode").asLong(0L),
                n.path("changelog").asText(""),
                n.path("sizeBytes").asLong(0L),
                n.path("releaseAudience").asText("all"),  // missing field → "all" (safe default)
                sha256
        );
        return new Snapshot(info, parsedApk.toString());
    }

    static URI resolveApkUrl(String manifestUrl, String apkReference) throws IOException {
        URI manifest = URI.create(manifestUrl);
        URI resolved;
        if (apkReference.matches("[A-Za-z0-9._-]+\\.apk")) {
            resolved = manifest.resolve(apkReference);
        } else {
            resolved = URI.create(apkReference);
            String manifestHost = manifest.getHost();
            if (!resolved.isAbsolute() || !resolved.getPath().endsWith(".apk")
                    || (manifestHost == null || !manifestHost.equalsIgnoreCase(resolved.getHost()))) {
                throw new IOException("APK manifest contains an invalid download filename");
            }
        }
        if (!"https".equalsIgnoreCase(resolved.getScheme()) || resolved.getHost() == null
                || resolved.getUserInfo() != null) {
            throw new IOException("APK manifest resolved to an invalid HTTPS URL");
        }
        return resolved;
    }

    private JsonNode getJson(String url) throws Exception {
        HttpRequest req = HttpRequest.newBuilder(URI.create(url))
                .header("Accept", "application/json")
                .header("User-Agent", "db-world-backend")
                .timeout(Duration.ofSeconds(10))
                .GET()
                .build();
        HttpResponse<String> resp = http.send(req, HttpResponse.BodyHandlers.ofString());
        if (resp.statusCode() == 404) {
            // A real answer: the repo has no releases. Distinct from the cases below.
            log.info("GET {} returned 404 — nothing published", url);
            return null;
        }
        if (resp.statusCode() != 200) {
            // Rate limit, 5xx, anything else: we did not get an answer. Throwing keeps this
            // out of the "nothing published" path and leaves the last good value in place.
            throw new IOException("GET " + url + " returned " + resp.statusCode());
        }
        return MAPPER.readTree(resp.body());
    }
}
