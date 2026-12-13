package com.db.dbworld.app.appupdate.service;

import com.db.dbworld.app.appupdate.entity.AppReleaseEventEntity;
import com.db.dbworld.app.appupdate.repository.AppReleaseEventRepository;
import lombok.RequiredArgsConstructor;
import org.springframework.data.domain.PageRequest;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import tools.jackson.core.JacksonException;
import tools.jackson.databind.ObjectMapper;

import java.time.LocalDateTime;
import java.util.List;

@Service
@RequiredArgsConstructor
public class AppReleaseEventService {

    private static final ObjectMapper MAPPER = new ObjectMapper();

    public record ReleaseEvent(
            long id,
            String action,
            String actor,
            String reason,
            String targetType,
            String target,
            String before,
            String after,
            String outcome,
            LocalDateTime occurredAt,
            LocalDateTime createdAt
    ) {}

    public record HistoryPage(List<ReleaseEvent> items, Long nextCursor) {}

    private final AppReleaseEventRepository repository;

    @Transactional
    public AppReleaseEventEntity record(String action, String actor, String reason,
                                        String targetType, String target,
                                        Object before, Object after) {
        AppReleaseEventEntity entity = AppReleaseEventEntity.builder()
                .action(action)
                .actor(normalizeActor(actor))
                .reason(blankToNull(reason))
                .targetType(targetType)
                .target(target)
                .beforeState(json(before))
                .afterState(json(after))
                .outcome("SUCCEEDED")
                .occurredAt(LocalDateTime.now())
                .build();
        return repository.save(entity);
    }

    @Transactional(readOnly = true)
    public HistoryPage history(Long cursor, int limit) {
        int size = Math.max(1, Math.min(100, limit));
        List<AppReleaseEventEntity> rows = cursor == null
                ? repository.findAllByOrderByIdDesc(PageRequest.of(0, size + 1))
                : repository.findByIdLessThanOrderByIdDesc(cursor, PageRequest.of(0, size + 1));
        boolean hasMore = rows.size() > size;
        List<AppReleaseEventEntity> page = hasMore ? rows.subList(0, size) : rows;
        return new HistoryPage(page.stream().map(this::toModel).toList(),
                hasMore ? page.get(page.size() - 1).getId() : null);
    }

    private ReleaseEvent toModel(AppReleaseEventEntity event) {
        return new ReleaseEvent(
                event.getId(),
                event.getAction(),
                event.getActor(),
                event.getReason(),
                event.getTargetType(),
                event.getTarget(),
                event.getBeforeState(),
                event.getAfterState(),
                event.getOutcome(),
                event.getOccurredAt(),
                event.getOccurredAt());
    }

    private String json(Object value) {
        if (value == null) {
            return null;
        }
        try {
            return MAPPER.writeValueAsString(value);
        } catch (JacksonException e) {
            return String.valueOf(value);
        }
    }

    private static String normalizeActor(String actor) {
        return actor == null || actor.isBlank() ? "admin" : actor.trim();
    }

    private static String blankToNull(String value) {
        return value == null || value.isBlank() ? null : value.trim();
    }
}
