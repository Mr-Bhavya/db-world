package com.db.dbworld.security.auth;

import com.db.dbworld.audit.activity.service.LoginDataService;
import com.db.dbworld.core.role.entity.RoleEntity;
import com.db.dbworld.core.role.enums.Role;
import com.db.dbworld.core.user.entity.UserEntity;
import com.db.dbworld.core.user.mapper.UserMapper;
import com.db.dbworld.core.user.service.UserService;
import com.db.dbworld.security.dto.AuthToken;
import com.db.dbworld.security.dto.SessionContext;
import com.db.dbworld.security.entity.RefreshTokenEntity;
import com.db.dbworld.security.entity.RefreshTokenEntity.RevokeReason;
import com.db.dbworld.security.enums.ClientPlatform;
import com.db.dbworld.security.repository.RefreshTokenRepository;
import jakarta.persistence.EntityManager;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.data.jpa.test.autoconfigure.DataJpaTest;
import org.springframework.boot.jdbc.test.autoconfigure.AutoConfigureTestDatabase;
import org.springframework.boot.test.context.TestConfiguration;
import org.springframework.cache.CacheManager;
import org.springframework.cache.support.NoOpCacheManager;
import org.springframework.context.annotation.Bean;
import org.springframework.context.annotation.Import;
import org.springframework.security.authentication.AuthenticationManager;
import org.springframework.security.authentication.BadCredentialsException;
import org.springframework.test.context.ActiveProfiles;
import org.springframework.test.context.bean.override.mockito.MockitoBean;
import org.springframework.transaction.PlatformTransactionManager;
import org.springframework.transaction.annotation.Propagation;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.transaction.support.TransactionTemplate;

import java.time.Instant;
import java.util.UUID;
import java.util.concurrent.CountDownLatch;
import java.util.concurrent.Executors;
import java.util.concurrent.TimeUnit;
import java.util.concurrent.TimeoutException;
import java.util.concurrent.atomic.AtomicInteger;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;
import static org.mockito.ArgumentMatchers.*;
import static org.mockito.Mockito.*;

@DataJpaTest
@ActiveProfiles("test")
@AutoConfigureTestDatabase(replace = AutoConfigureTestDatabase.Replace.NONE)
@Import(AuthenticationService.class)
@Transactional(propagation = Propagation.NOT_SUPPORTED)
class RefreshRotationConcurrencyTest {
    @TestConfiguration
    static class CacheStub {
        @Bean CacheManager cacheManager() { return new NoOpCacheManager(); }
    }

    @Autowired AuthenticationService service;
    @Autowired RefreshTokenRepository repository;
    @Autowired EntityManager entityManager;
    @Autowired PlatformTransactionManager transactionManager;
    @MockitoBean AuthenticationManager authenticationManager;
    @MockitoBean JwtService jwtService;
    @MockitoBean LoginDataService loginDataService;
    @MockitoBean UserService userService;
    @MockitoBean UserMapper userMapper;
    @MockitoBean SessionRevocationService revocationService;

    @Test
    void concurrentRefreshesShareOneSuccessorAndLateReuseRevocationCommits() throws Exception {
        var tx = new TransactionTemplate(transactionManager);
        UUID familyId = UUID.randomUUID();
        SessionContext context = new SessionContext(ClientPlatform.ANDROID, "rotation-test", "127.0.0.1");
        UUID originalId = tx.execute(status -> {
            var roles = entityManager.createQuery("SELECT r FROM RoleEntity r WHERE r.name = :name", RoleEntity.class)
                    .setParameter("name", Role.VIEWER).getResultList();
            RoleEntity role = roles.isEmpty() ? new RoleEntity() : roles.getFirst();
            if (roles.isEmpty()) {
                role.setName(Role.VIEWER);
                entityManager.persist(role);
            }
            UserEntity user = new UserEntity();
            user.setEmail("rotation-" + familyId + "@example.com");
            user.setRole(role);
            entityManager.persist(user);
            RefreshTokenEntity token = new RefreshTokenEntity();
            token.setFamilyId(familyId);
            token.setUser(user);
            token.setPlatform(context.platform());
            token.setUserAgent(context.userAgent());
            token.setExpiry(Instant.now().plusSeconds(3600));
            repository.saveAndFlush(token);
            return token.getId();
        });
        var mintEntered = new CountDownLatch(1);
        var releaseMint = new CountDownLatch(1);
        var mints = new AtomicInteger();
        when(jwtService.generateToken(any())).thenAnswer(invocation -> {
            if (mints.incrementAndGet() == 1) {
                mintEntered.countDown();
                if (!releaseMint.await(10, TimeUnit.SECONDS)) throw new IllegalStateException("Mint wait timed out");
            }
            return "access-token";
        });
        try (var executor = Executors.newFixedThreadPool(2)) {
            var first = executor.submit(() -> service.refreshToken(originalId.toString(), context));
            assertThat(mintEntered.await(10, TimeUnit.SECONDS)).isTrue();
            var secondStarted = new CountDownLatch(1);
            var second = executor.submit(() -> {
                secondStarted.countDown();
                return service.refreshToken(originalId.toString(), context);
            });
            try {
                assertThat(secondStarted.await(5, TimeUnit.SECONDS)).isTrue();
                assertThatThrownBy(() -> second.get(150, TimeUnit.MILLISECONDS)).isInstanceOf(TimeoutException.class);
            } finally {
                releaseMint.countDown();
            }
            AuthToken a = first.get(10, TimeUnit.SECONDS);
            AuthToken b = second.get(10, TimeUnit.SECONDS);
            assertThat(a.refreshToken()).isEqualTo(b.refreshToken());
            assertThat(repository.findByFamilyId(familyId)).hasSize(2);
            verifyNoInteractions(revocationService);
        }

        tx.executeWithoutResult(status -> {
            var original = repository.findById(originalId).orElseThrow();
            original.setUsedAt(Instant.now().minusSeconds(61));
            repository.save(original);
        });
        when(revocationService.revokeAll(anyLong(), eq(RevokeReason.REUSE_DETECTED), isNull()))
                .thenAnswer(invocation -> repository.revokeAllForUser(invocation.getArgument(0),
                        RevokeReason.REUSE_DETECTED, Instant.now()));
        assertThatThrownBy(() -> service.refreshToken(originalId.toString(), context))
                .isInstanceOf(BadCredentialsException.class);
        assertThat(repository.findByFamilyId(familyId)).allSatisfy(token ->
                assertThat(token.getRevokedReason()).isEqualTo(RevokeReason.REUSE_DETECTED));
    }
}
