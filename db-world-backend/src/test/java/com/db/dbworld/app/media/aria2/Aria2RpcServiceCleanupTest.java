package com.db.dbworld.app.media.aria2;

import org.apache.logging.log4j.Level;
import org.apache.logging.log4j.LogManager;
import org.apache.logging.log4j.core.LogEvent;
import org.apache.logging.log4j.core.Logger;
import org.apache.logging.log4j.core.appender.AbstractAppender;
import org.apache.logging.log4j.core.config.Property;
import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.ValueSource;
import org.springframework.http.HttpStatus;
import org.springframework.http.MediaType;
import org.springframework.test.web.client.MockRestServiceServer;
import org.springframework.web.client.RestTemplate;
import tools.jackson.databind.ObjectMapper;

import java.util.ArrayList;
import java.util.List;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;
import static org.springframework.test.web.client.match.MockRestRequestMatchers.jsonPath;
import static org.springframework.test.web.client.match.MockRestRequestMatchers.requestTo;
import static org.springframework.test.web.client.response.MockRestResponseCreators.withStatus;

class Aria2RpcServiceCleanupTest {
    private static final String RPC_URL = "http://localhost:6800/jsonrpc";
    private static final String GID = "9a9848084b09ae09";
    private static final String MISSING_GID = "{\"error\":{\"code\":1,\"message\":\"GID " + GID + " is not found\"}}";
    private final List<LogEvent> warnings = new ArrayList<>();
    private MockRestServiceServer server;
    private Aria2RpcService service;
    private Aria2DownloadMappingService mappings;
    private Logger logger;
    private Level previousLevel;
    private AbstractAppender capture;

    @BeforeEach
    void setUp() {
        RestTemplate restTemplate = new RestTemplate();
        server = MockRestServiceServer.bindTo(restTemplate).build();
        ObjectMapper mapper = new ObjectMapper();
        mappings = new Aria2DownloadMappingService();
        mappings.addMapping("job", GID);
        service = new Aria2RpcService(restTemplate, mapper, new Aria2ResponseMapper(mapper),
                mappings, RPC_URL, "test");
        logger = (Logger) LogManager.getLogger(Aria2RpcService.class);
        previousLevel = logger.getLevel();
        logger.setLevel(Level.DEBUG);
        capture = new AbstractAppender("aria2-cleanup-test", null, null, true, Property.EMPTY_ARRAY) {
            @Override
            public void append(LogEvent event) {
                if (event.getLevel().isMoreSpecificThan(Level.WARN)) warnings.add(event.toImmutable());
            }
        };
        capture.start();
        logger.addAppender(capture);
    }

    @AfterEach
    void tearDown() {
        logger.removeAppender(capture);
        logger.setLevel(previousLevel);
        capture.stop();
    }

    @ParameterizedTest
    @ValueSource(ints = {200, 400})
    void repeatedCleanupOfMissingGidIsQuietAndRemovesMapping(int status) {
        for (int attempt = 0; attempt < 2; attempt++) {
            rpc("aria2.tellStatus", status, MISSING_GID);
            rpc("aria2.forceRemove", status, MISSING_GID);
            rpc("aria2.tellStatus", status, MISSING_GID);
            rpc("aria2.removeDownloadResult", status, MISSING_GID);
        }

        for (int attempt = 0; attempt < 2; attempt++) {
            service.forceRemove(GID);
            service.removeDownloadResult(GID);
        }

        assertThat(mappings.getJobIdByGid(GID)).isNull();
        assertThat(warnings).isEmpty();
        server.verify();
    }

    @ParameterizedTest
    @ValueSource(strings = {
            "{\"error\":{\"code\":2,\"message\":\"GID 9a9848084b09ae09 is not found\"}}",
            "{\"error\":{\"code\":1,\"message\":\"File is not found\"}}",
            "not json"
    })
    void unexpectedCleanupErrorsAreStillReported(String body) {
        rpc("aria2.tellStatus", 200, "{\"result\":{\"gid\":\"" + GID + "\",\"followedBy\":[]}}");
        rpc("aria2.forceRemove", 400, body);

        assertThatThrownBy(() -> service.forceRemove(GID)).hasMessageContaining("forceRemove failed");
        assertThat(mappings.getJobIdByGid(GID)).isEqualTo("job");
        assertThat(warnings).anyMatch(event -> event.getLevel() == Level.ERROR
                && event.getMessage().getFormattedMessage().contains("RPC call failed"));
        server.verify();
    }

    @ParameterizedTest
    @ValueSource(ints = {200, 400})
    void missingGidDuringNonCleanupOperationStillFails(int status) {
        rpc("aria2.unpause", status, MISSING_GID);

        assertThatThrownBy(() -> service.unpause(GID)).hasMessageContaining("unpause failed");
        assertThat(warnings).anyMatch(event -> event.getLevel() == Level.ERROR
                && event.getMessage().getFormattedMessage().contains("RPC call failed"));
        server.verify();
    }

    private void rpc(String method, int status, String body) {
        server.expect(requestTo(RPC_URL))
                .andExpect(jsonPath("$.method").value(method))
                .andExpect(jsonPath("$.params[1]").value(GID))
                .andRespond(withStatus(HttpStatus.valueOf(status)).body(body).contentType(MediaType.APPLICATION_JSON));
    }
}
