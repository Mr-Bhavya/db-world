package com.db.dbworld.core.push;

import com.db.dbworld.app.admin.config.registry.ConfigKeys;
import com.db.dbworld.app.admin.config.service.SettingsService;
import lombok.RequiredArgsConstructor;
import lombok.extern.log4j.Log4j2;
import org.springframework.stereotype.Component;

import java.util.List;

/**
 * Topic names and topic cleanup, shared by {@link PushService} and session revocation.
 *
 * <p>Deleting a token row is not enough to stop notifications: broadcasts are delivered by FCM
 * topic membership, which lives at Google rather than in our table. Every path that forgets a
 * device therefore has to unsubscribe it from the topics first. This class has no dependency on
 * the user services so the security layer can use it without creating a bean cycle.
 */
@Log4j2
@Component
@RequiredArgsConstructor
public class PushTopics {

    static final String DEFAULT_BROADCAST_TOPIC = "ipo-all";
    static final String ADMIN_TOPIC = "dbworld-admins";

    private final PushSender sender;
    private final SettingsService settings;

    public String broadcastTopic() {
        String configured = settings.getString(ConfigKeys.PUSH_IPO_TOPIC);
        return (configured == null || configured.isBlank()) ? DEFAULT_BROADCAST_TOPIC : configured.trim();
    }

    /** Removes tokens from every topic this app subscribes devices to. Best-effort, never throws. */
    public void unsubscribeAll(List<String> tokens) {
        List<String> clean = tokens == null ? List.of()
                : tokens.stream().filter(t -> t != null && !t.isBlank()).map(String::trim).distinct().toList();
        if (clean.isEmpty()) {
            return;
        }
        for (String topic : List.of(broadcastTopic(), ADMIN_TOPIC)) {
            try {
                sender.unsubscribeFromTopic(clean, topic);
            } catch (Exception e) {
                log.debug("Unsubscribe of {} token(s) from '{}' failed: {}", clean.size(), topic, e.toString());
            }
        }
    }
}
