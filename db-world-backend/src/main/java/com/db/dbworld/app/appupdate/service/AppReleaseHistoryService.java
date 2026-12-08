package com.db.dbworld.app.appupdate.service;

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
import java.time.Clock;
import java.time.Duration;
import java.time.Instant;
import java.util.ArrayList;
import java.util.Comparator;
import java.util.List;

/**
 * Published Android releases, newest first, used to tell an admin how far behind an install is.
 *
 * <p>Version codes cannot answer that: the scheme changed from small counters to minutes since the
 * epoch, so subtracting codes is meaningless. Counting the releases published after the one a
 * device runs is exact regardless of scheme. Release tags are {@code v<versionName>}.
 *
 * <p>Only the admin page reads this, so the list is fetched on demand and cached for 30 minutes,
 * keeping well inside GitHub's unauthenticated limit of 60 requests an hour.
 */
@Slf4j
@Service
public class AppReleaseHistoryService {

    private static final Duration CACHE_TTL = Duration.ofMinutes(30);
    private static final Duration RETRY_AFTER_FAILURE = Duration.ofMinutes(5);
    private static final ObjectMapper MAPPER = new ObjectMapper();

    /** One published release. */
    public record Release(String versionName, Instant publishedAt) {}

    /**
     * How far an install trails the newest release.
     *
     * @param releasesBehind releases published after the installed one; null when the installed
     *                       version is not in the release list (local or pre-release build)
     * @param daysBehind     days since the first newer release came out; 0 when up to date
     */
    public record Lag(Integer releasesBehind, Long daysBehind) {
        static final Lag UNKNOWN = new Lag(null, null);
    }

    @Value("${app.github-repo:Mr-Bhavya/db-world}")
    private String githubRepo;

    private final HttpClient http = HttpClient.newBuilder()
            .connectTimeout(Duration.ofSeconds(8))
            .followRedirects(HttpClient.Redirect.NORMAL)
            .build();
    private final Clock clock;

    private volatile List<Release> cached = List.of();
    private volatile Instant nextFetchAt = Instant.EPOCH;

    public AppReleaseHistoryService() {
        this(Clock.systemUTC());
    }

    AppReleaseHistoryService(Clock clock) {
        this.clock = clock;
    }

    /** Published releases newest first; the last good list when GitHub cannot be reached. */
    public synchronized List<Release> releases() {
        Instant now = clock.instant();
        if (now.isBefore(nextFetchAt)) {
            return cached;
        }
        try {
            cached = fetch();
            nextFetchAt = now.plus(CACHE_TTL);
        } catch (Exception e) {
            log.warn("GitHub release history lookup failed: {}; keeping {} cached release(s)",
                    e.toString(), cached.size());
            nextFetchAt = now.plus(RETRY_AFTER_FAILURE);
        }
        return cached;
    }

    public Lag lagOf(String versionName) {
        return lagOf(releases(), versionName, clock.instant());
    }

    static Lag lagOf(List<Release> newestFirst, String versionName, Instant now) {
        String wanted = normalize(versionName);
        if (wanted.isEmpty() || newestFirst.isEmpty()) {
            return Lag.UNKNOWN;
        }
        for (int i = 0; i < newestFirst.size(); i++) {
            if (wanted.equals(normalize(newestFirst.get(i).versionName()))) {
                if (i == 0) {
                    return new Lag(0, 0L);
                }
                Instant firstNewer = newestFirst.get(i - 1).publishedAt();
                long days = firstNewer == null ? 0L : Math.max(0L, Duration.between(firstNewer, now).toDays());
                return new Lag(i, days);
            }
        }
        return Lag.UNKNOWN;
    }

    static String normalize(String version) {
        if (version == null) {
            return "";
        }
        String v = version.trim();
        return v.startsWith("v") || v.startsWith("V") ? v.substring(1) : v;
    }

    private List<Release> fetch() throws Exception {
        HttpRequest req = HttpRequest.newBuilder(URI.create(
                        "https://api.github.com/repos/" + githubRepo + "/releases?per_page=100"))
                .header("Accept", "application/vnd.github+json")
                .header("User-Agent", "db-world-backend")
                .timeout(Duration.ofSeconds(10))
                .GET()
                .build();
        HttpResponse<String> resp = http.send(req, HttpResponse.BodyHandlers.ofString());
        if (resp.statusCode() != 200) {
            throw new IOException("GitHub releases returned " + resp.statusCode());
        }
        return parse(MAPPER.readTree(resp.body()));
    }

    static List<Release> parse(JsonNode releases) {
        List<Release> out = new ArrayList<>();
        for (JsonNode r : releases) {
            if (r.path("draft").asBoolean(false) || r.path("prerelease").asBoolean(false)) {
                continue;
            }
            String name = normalize(r.path("tag_name").asText(""));
            String published = r.path("published_at").asText("");
            if (name.isEmpty() || published.isEmpty()) {
                continue;
            }
            out.add(new Release(name, Instant.parse(published)));
        }
        out.sort(Comparator.comparing(Release::publishedAt).reversed());
        return List.copyOf(out);
    }
}
