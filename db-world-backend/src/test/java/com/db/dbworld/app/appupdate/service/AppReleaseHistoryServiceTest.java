package com.db.dbworld.app.appupdate.service;

import com.db.dbworld.app.appupdate.service.AppReleaseHistoryService.Lag;
import com.db.dbworld.app.appupdate.service.AppReleaseHistoryService.Release;
import com.fasterxml.jackson.databind.ObjectMapper;
import org.junit.jupiter.api.Test;

import java.time.Instant;
import java.util.List;

import static org.assertj.core.api.Assertions.assertThat;

class AppReleaseHistoryServiceTest {

    private static final Instant NOW = Instant.parse("2026-12-20T00:00:00Z");
    private static final List<Release> RELEASES = List.of(
            new Release("3.2.0", Instant.parse("2026-12-15T00:00:00Z")),
            new Release("3.1.0", Instant.parse("2026-12-01T00:00:00Z")),
            new Release("3.0.0", Instant.parse("2026-11-01T00:00:00Z")));

    @Test
    void lagOf_countsNewerReleasesAndDaysSinceTheFirstNewerOne() {
        assertThat(AppReleaseHistoryService.lagOf(RELEASES, "v3.0.0", NOW)).isEqualTo(new Lag(2, 19L));
        assertThat(AppReleaseHistoryService.lagOf(RELEASES, "3.1.0", NOW)).isEqualTo(new Lag(1, 5L));
        assertThat(AppReleaseHistoryService.lagOf(RELEASES, "3.2.0", NOW)).isEqualTo(new Lag(0, 0L));
    }

    @Test
    void lagOf_unpublishedOrMissingVersion_isUnknown() {
        assertThat(AppReleaseHistoryService.lagOf(RELEASES, "3.3.0-local", NOW)).isEqualTo(Lag.UNKNOWN);
        assertThat(AppReleaseHistoryService.lagOf(RELEASES, null, NOW)).isEqualTo(Lag.UNKNOWN);
        assertThat(AppReleaseHistoryService.lagOf(List.of(), "3.0.0", NOW)).isEqualTo(Lag.UNKNOWN);
    }

    @Test
    void parse_skipsDraftsAndPrereleasesAndSortsNewestFirst() throws Exception {
        var json = new ObjectMapper().readTree("""
                [
                  {"tag_name":"v3.0.0","published_at":"2026-11-01T00:00:00Z"},
                  {"tag_name":"v3.2.0-rc1","prerelease":true,"published_at":"2026-12-10T00:00:00Z"},
                  {"tag_name":"v3.2.0","draft":true,"published_at":""},
                  {"tag_name":"v3.1.0","published_at":"2026-12-01T00:00:00Z"}
                ]""");

        assertThat(AppReleaseHistoryService.parse(json)).extracting(Release::versionName)
                .containsExactly("3.1.0", "3.0.0");
    }
}
