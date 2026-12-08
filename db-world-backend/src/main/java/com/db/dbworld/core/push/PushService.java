package com.db.dbworld.core.push;

import com.db.dbworld.app.admin.config.registry.ConfigKeys;
import com.db.dbworld.app.admin.config.service.SettingsService;
import com.db.dbworld.core.role.enums.Role;
import com.db.dbworld.core.user.entity.UserEntity;
import com.db.dbworld.core.user.service.UserService;
import lombok.extern.log4j.Log4j2;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import java.time.Clock;
import java.time.Instant;
import java.util.Collection;
import java.util.List;
import java.util.Map;
import java.util.Optional;

/**
 * Device-token registration + broadcast entry point for push notifications. Registration upserts a
 * device's FCM token (unique) and subscribes it to the broadcast topic; broadcasting sends one
 * message to that topic so every subscribed device is reached (the "notify everyone" model). All
 * delivery goes through the injected {@link PushSender} — a no-op logger until FCM is configured —
 * and is gated by the {@code push.enabled} setting, so this is safe to call unconditionally.
 */
@Log4j2
@Service
public class PushService {

    /** Topic reaching admin/owner devices only — for admin-facing alerts (new requests, ingestion). */
    static final String ADMIN_TOPIC = PushTopics.ADMIN_TOPIC;

    private final PushDeviceTokenRepository tokenRepo;
    private final PushSender sender;
    private final SettingsService settings;
    private final UserService userService;
    private final PushTopics topics;
    private final Clock clock;

    @Autowired
    public PushService(PushDeviceTokenRepository tokenRepo, PushSender sender, SettingsService settings,
                       UserService userService, PushTopics topics) {
        this(tokenRepo, sender, settings, userService, topics, Clock.systemUTC());
    }

    PushService(PushDeviceTokenRepository tokenRepo, PushSender sender, SettingsService settings,
                UserService userService, PushTopics topics, Clock clock) {
        this.tokenRepo = tokenRepo;
        this.sender = sender;
        this.settings = settings;
        this.userService = userService;
        this.topics = topics;
        this.clock = clock;
    }

    /** Register (or refresh) a device token for a user and subscribe it to the broadcast topic. */
    @Transactional
    public void register(Long userId, String token, String platform) {
        register(userId, token, platform, null);
    }

    /**
     * Register (or refresh) a device token. {@code installId} ties the token to one app install so
     * targeted pushes (update reminders) reach that device rather than every device of the user.
     * An install keeps one token: when FCM rotates it, the old token is forgotten because it would
     * only fail.
     */
    @Transactional
    public void register(Long userId, String token, String platform, String installId) {
        if (token == null || token.isBlank()) {
            return;
        }
        String clean = token.trim();
        String install = installId == null || installId.isBlank() ? null : installId.trim();
        Instant now = clock.instant();
        if (install != null) {
            List<String> rotated = tokenRepo.findByInstallId(install).stream()
                    .map(PushDeviceTokenEntity::getToken)
                    .filter(t -> !clean.equals(t))
                    .toList();
            if (!rotated.isEmpty()) {
                topics.unsubscribeAll(rotated);
                rotated.forEach(tokenRepo::deleteByToken);
            }
        }
        PushDeviceTokenEntity entity = tokenRepo.findByToken(clean).orElseGet(PushDeviceTokenEntity::new);
        entity.setUserId(userId);
        entity.setToken(clean);
        entity.setPlatform(platform);
        entity.setInstallId(install);
        entity.setLastSeenAt(now);
        tokenRepo.save(entity);
        sender.subscribeToTopic(List.of(clean), topic());
        syncAdminSubscription(userId, clean);
    }

    /**
     * Keep this device's admin-topic membership in step with the user's current role: admins/owners
     * are subscribed, everyone else is unsubscribed (so a demoted user or a re-used shared device
     * stops receiving admin pushes). Fully defensive — a missing user or any lookup failure must
     * never break device registration.
     */
    private void syncAdminSubscription(Long userId, String cleanToken) {
        boolean isAdmin = false;
        try {
            if (userId != null) {
                UserEntity user = userService.getUserEntityById(userId);
                Role role = (user != null && user.getRole() != null) ? user.getRole().getName() : null;
                isAdmin = role == Role.ADMIN || role == Role.OWNER;
            }
        } catch (Exception e) {
            log.debug("Admin-subscription role lookup failed for userId={} — treating as non-admin: {}",
                    userId, e.toString());
        }
        try {
            if (isAdmin) {
                sender.subscribeToTopic(List.of(cleanToken), ADMIN_TOPIC);
            } else {
                sender.unsubscribeFromTopic(List.of(cleanToken), ADMIN_TOPIC);
            }
        } catch (Exception e) {
            log.debug("Admin-topic (un)subscribe failed for userId={}: {}", userId, e.toString());
        }
    }

    /** Forget a device token (e.g. logout / permission revoked). */
    @Transactional
    public void unregister(String token) {
        unregister(null, token);
    }

    /**
     * Forget a device token and remove it from every topic. Deleting the row alone left the device
     * subscribed at FCM, so it kept receiving broadcasts and admin alerts after logout. When
     * {@code userId} is given, only that user's token (or an unknown one) is removed, so one
     * account cannot silence another account's device.
     */
    @Transactional
    public void unregister(Long userId, String token) {
        if (token == null || token.isBlank()) {
            return;
        }
        String clean = token.trim();
        Optional<PushDeviceTokenEntity> existing = tokenRepo.findByToken(clean);
        if (userId != null && existing.isPresent() && !userId.equals(existing.get().getUserId())) {
            log.info("Push unregister ignored: token belongs to another user");
            return;
        }
        topics.unsubscribeAll(List.of(clean));
        if (existing.isPresent()) {
            tokenRepo.deleteByToken(clean);
        }
    }

    /** Broadcast one notification to everyone (the shared topic), honouring the enable flag. Kept
     * app-agnostic — IPO is just the first caller; any feature can broadcast through here. The
     * {@code channelId} tags the Android notification channel (e.g. {@code "ipo"}, {@code "cinema"});
     * pass null/blank for the device default. */
    public void broadcast(String title, String body, Map<String, String> data, String channelId) {
        if (!settings.getBoolean(ConfigKeys.PUSH_ENABLED)) {
            log.debug("Push disabled (push.enabled=false) — skipping broadcast '{}'", title);
            return;
        }
        sender.sendToTopic(topic(), title, body, data == null ? Map.of() : data, channelId);
    }

    /** Broadcast one notification to admin/owner devices only (the {@link #ADMIN_TOPIC}), honouring
     * the enable flag exactly like {@link #broadcast}. Used for admin-facing alerts (channel
     * {@code "admin"}). */
    public void broadcastToAdmins(String title, String body, Map<String, String> data, String channelId) {
        if (!settings.getBoolean(ConfigKeys.PUSH_ENABLED)) {
            log.debug("Push disabled (push.enabled=false) — skipping admin broadcast '{}'", title);
            return;
        }
        sender.sendToTopic(ADMIN_TOPIC, title, body, data == null ? Map.of() : data, channelId);
    }

    /**
     * Deliver one notification to specific users (targeted push, not a broadcast) — used for
     * per-user alerts like "your request was fulfilled". Looks up every device token registered to
     * any of {@code userIds}, dedupes, and hands them to the sender. Gated on {@code push.enabled}
     * and fully best-effort: no tokens (or any failure) is a clean no-op that never propagates.
     */
    public void sendToUsers(Collection<Long> userIds, String title, String body,
                            Map<String, String> data, String channelId) {
        if (!settings.getBoolean(ConfigKeys.PUSH_ENABLED)) {
            log.debug("Push disabled (push.enabled=false) — skipping user push '{}'", title);
            return;
        }
        if (userIds == null || userIds.isEmpty()) {
            return;
        }
        try {
            List<String> tokens = tokenRepo.findByUserIdIn(userIds).stream()
                    .map(PushDeviceTokenEntity::getToken)
                    .filter(t -> t != null && !t.isBlank())
                    .distinct()
                    .toList();
            if (tokens.isEmpty()) {
                return;
            }
            prune(sender.sendToTokens(tokens, title, body, data == null ? Map.of() : data, channelId));
        } catch (Exception e) {
            log.warn("User push '{}' failed for {} user(s): {}", title, userIds.size(), e.toString());
        }
    }

    /**
     * Deliver one notification to specific app installs, for example an update reminder that should
     * reach the outdated phone and not the user's already-updated tablet.
     *
     * @return number of device tokens a push was attempted for
     */
    public int sendToInstalls(Collection<String> installIds, String title, String body,
                              Map<String, String> data, String channelId) {
        if (!settings.getBoolean(ConfigKeys.PUSH_ENABLED) || installIds == null || installIds.isEmpty()) {
            return 0;
        }
        try {
            List<String> tokens = tokenRepo.findByInstallIdIn(installIds).stream()
                    .map(PushDeviceTokenEntity::getToken)
                    .filter(t -> t != null && !t.isBlank())
                    .distinct()
                    .toList();
            if (!tokens.isEmpty()) {
                prune(sender.sendToTokens(tokens, title, body, data == null ? Map.of() : data, channelId));
            }
            return tokens.size();
        } catch (Exception e) {
            log.warn("Install push '{}' failed for {} install(s): {}", title, installIds.size(), e.toString());
            return 0;
        }
    }

    /** Drops tokens FCM reported as no longer registered (app uninstalled or data cleared). */
    private void prune(List<String> deadTokens) {
        if (deadTokens == null || deadTokens.isEmpty()) {
            return;
        }
        try {
            deadTokens.forEach(tokenRepo::deleteByToken);
            log.info("Removed {} unregistered push token(s)", deadTokens.size());
        } catch (Exception e) {
            log.warn("Could not remove unregistered push tokens: {}", e.toString());
        }
    }

    /** Whether push is enabled (the master flag) — for admin diagnostics. */
    public boolean isEnabled() {
        return settings.getBoolean(ConfigKeys.PUSH_ENABLED);
    }

    /** Whether a real FCM transport is wired + ready (vs the no-op logger) — for admin diagnostics. */
    public boolean isTransportReady() {
        return sender.isReady();
    }

    /** The configured broadcast topic, falling back to the built-in default when blank/unset. */
    public String topic() {
        return topics.broadcastTopic();
    }
}
