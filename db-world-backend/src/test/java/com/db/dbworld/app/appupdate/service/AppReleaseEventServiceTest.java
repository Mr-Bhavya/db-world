package com.db.dbworld.app.appupdate.service;

import com.db.dbworld.app.appupdate.entity.AppReleaseEventEntity;
import com.db.dbworld.app.appupdate.repository.AppReleaseEventRepository;
import com.fasterxml.jackson.databind.ObjectMapper;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.extension.ExtendWith;
import org.mockito.ArgumentCaptor;
import org.mockito.Mock;
import org.mockito.junit.jupiter.MockitoExtension;
import org.springframework.data.domain.Pageable;

import java.time.Instant;
import java.time.LocalDateTime;
import java.util.List;
import java.util.Map;

import static org.assertj.core.api.Assertions.assertThat;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;

@ExtendWith(MockitoExtension.class)
class AppReleaseEventServiceTest {

    @Mock AppReleaseEventRepository repository;

    @Test
    void historyUsesStableIdCursorAndExposesTheNextPageCursor() {
        LocalDateTime now = LocalDateTime.parse("2026-12-13T11:00:00");
        when(repository.findAllByOrderByIdDesc(any(Pageable.class))).thenReturn(List.of(
                event(30L, now), event(29L, now), event(28L, now)));

        var page = service().history(null, 2);

        assertThat(page.items()).extracting(AppReleaseEventService.ReleaseEvent::id)
                .containsExactly(30L, 29L);
        assertThat(page.nextCursor()).isEqualTo(29L);
        assertThat(page.items().get(0).createdAt()).isEqualTo(now);
        assertThat(page.items().get(0).target()).isEqualTo("1000");
    }

    @Test
    void recordSerializesTimestampedStateAsJson() throws Exception {
        service().record(
                "PROMOTE", "admin", "Validation complete", "APK_RELEASE", "1000",
                null, Map.of("releaseAudience", "all", "promotedAt", Instant.parse("2026-12-12T18:00:00Z")));

        ArgumentCaptor<AppReleaseEventEntity> captured = ArgumentCaptor.forClass(AppReleaseEventEntity.class);
        verify(repository).save(captured.capture());
        var state = new ObjectMapper().findAndRegisterModules().readTree(captured.getValue().getAfterState());
        assertThat(state.path("releaseAudience").asText()).isEqualTo("all");
        assertThat(state.path("promotedAt").isMissingNode()).isFalse();
        assertThat(state.path("promotedAt").isNumber()).isTrue();
    }

    private AppReleaseEventService service() {
        return new AppReleaseEventService(repository, new ObjectMapper().findAndRegisterModules());
    }

    private static AppReleaseEventEntity event(long id, LocalDateTime occurredAt) {
        return AppReleaseEventEntity.builder()
                .id(id)
                .action("PROMOTE")
                .actor("admin")
                .reason("Emergency rollout")
                .targetType("APK_RELEASE")
                .target("1000")
                .beforeState("{\"releaseAudience\":\"admin\"}")
                .afterState("{\"releaseAudience\":\"all\"}")
                .outcome("SUCCEEDED")
                .occurredAt(occurredAt)
                .build();
    }
}
