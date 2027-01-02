package com.db.dbworld.app.media.aria2;

import com.db.dbworld.core.exception.DbWorldException;
import com.db.dbworld.app.media.aria2.model.Aria2AddDownloadResponse;
import com.db.dbworld.app.media.aria2.model.Aria2GlobalStat;
import com.db.dbworld.app.media.aria2.model.Aria2StatusParam;
import com.db.dbworld.app.media.aria2.model.Aria2Version;
import tools.jackson.databind.JsonNode;
import tools.jackson.databind.ObjectMapper;
import tools.jackson.databind.node.ArrayNode;
import tools.jackson.databind.node.ObjectNode;
import tools.jackson.core.JacksonException;
import lombok.extern.log4j.Log4j2;
import org.springframework.beans.factory.annotation.Qualifier;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.http.HttpEntity;
import org.springframework.http.HttpHeaders;
import org.springframework.http.HttpMethod;
import org.springframework.http.MediaType;
import org.springframework.http.ResponseEntity;
import org.springframework.stereotype.Service;
import org.springframework.web.client.RestTemplate;
import org.springframework.web.client.HttpClientErrorException;

import java.util.List;
import java.util.Map;
import java.util.Set;

/**
 * Aria2 JSON-RPC client — migrated from com.db.dbworld.services.aria2.Aria2RpcService.
 *
 * Key differences from the old version:
 *  - No dependency on the old StatusService; the new pipeline tracks state via
 *    TrackingService inside Aria2DownloadStrategy.
 *  - Uses the new Aria2DownloadMappingService (O(1) reverse lookup).
 *  - pause()/unpause()/forceRemove() no longer call statusService.updateMirrorStatus*();
 *    the caller (Aria2DownloadStrategy) is responsible for state transitions.
 *  - Logging stays, post-RPC mapping bookkeeping is kept via handlePostRpcActions().
 */
@Log4j2
@Service("appAria2RpcService")
public class Aria2RpcService {

    private static final Set<String> DOWNLOAD_START_METHODS = Set.of(
            "aria2.addUri", "aria2.addTorrent", "aria2.addMetalink"
    );

    private final RestTemplate               restTemplate;
    private final ObjectMapper               objectMapper;
    private final Aria2ResponseMapper        responseMapper;
    private final Aria2DownloadMappingService mappingService;
    private final String                     aria2RpcUrl;
    private final String                     secretToken;

    public Aria2RpcService(
            @Qualifier("aria2RestTemplate") RestTemplate restTemplate,
            ObjectMapper objectMapper,
            @Qualifier("appAria2ResponseMapper") Aria2ResponseMapper responseMapper,
            @Qualifier("appAria2DownloadMappingService") Aria2DownloadMappingService mappingService,
            @Value("${aria2.rpc-url}") String aria2RpcUrl,
            @Value("${aria2.secret}") String secretToken) {
        this.restTemplate   = restTemplate;
        this.objectMapper   = objectMapper;
        this.responseMapper = responseMapper;
        this.mappingService = mappingService;
        this.aria2RpcUrl    = aria2RpcUrl;
        this.secretToken    = secretToken;
    }

    // ──────────────────────────────────────────────────────────────────────────
    // Start downloads
    // ──────────────────────────────────────────────────────────────────────────

    public Aria2AddDownloadResponse addUri(String jobId, String uri, Map<String, Object> options) {
        JsonNode result = callRpc("aria2.addUri",
                new Object[]{new String[]{uri}, options != null ? options : Map.of()}, jobId);
        Aria2AddDownloadResponse resp = responseMapper.mapToAddDownloadResponse(result);
        log.info("Queued URI download — GID: {}, jobId: {}", resp.getGid(), jobId);
        return resp;
    }

    public Aria2AddDownloadResponse addTorrent(String jobId, String base64Torrent,
                                               Map<String, Object> options) {
        JsonNode result = callRpc("aria2.addTorrent",
                new Object[]{base64Torrent, new String[]{}, options != null ? options : Map.of()}, jobId);
        Aria2AddDownloadResponse resp = responseMapper.mapToAddDownloadResponse(result);
        log.info("Queued torrent — GID: {}, jobId: {}", resp.getGid(), jobId);
        return resp;
    }

    // ──────────────────────────────────────────────────────────────────────────
    // Status queries
    // ──────────────────────────────────────────────────────────────────────────

    /** Lightweight poll — uses BASIC_KEYS (gid, status, sizes). */
    public Aria2StatusParam tellStatus(String gid) {
        return tellStatus(gid, Aria2StatusKeys.BASIC_KEYS);
    }

    public Aria2StatusParam tellStatus(String gid, Set<String> keys) {
        try {
            ObjectNode resp = buildAndSend(buildTellStatusRequest("aria2.tellStatus", gid, keys));
            return responseMapper.mapToDownloadStatus(extractResult(resp));
        } catch (Exception e) {
            if (isGidNotFound(e)) {
                log.debug("tellStatus skipped for missing GID {}", gid);
            } else {
                log.warn("tellStatus failed for GID {}: {}", gid, e.getMessage(), e);
            }
            throw new DbWorldException("tellStatus failed for GID " + gid + ": " + e.getMessage(), e);
        }
    }

    public Aria2StatusParam requestFinalStatus(String gid) {
        try {
            return tellStatus(gid, Aria2StatusKeys.FINAL_STATUS_KEYS);
        } catch (Exception e) {
            log.error("requestFinalStatus failed for GID {}", gid, e);
            return errorStatus(gid, e.getMessage());
        }
    }

    public List<Aria2StatusParam> getActiveDownloads() {
        JsonNode result = callRpc("aria2.tellActive", new Object[]{}, null);
        return responseMapper.mapToDownloadStatusList(result);
    }

    /**
     * Give an explicitly released job priority in aria2 and make room for it. The global
     * limit is shared with other aria2 clients and remains in effect until changed again.
     */
    public synchronized void startParallelDownload(String gid) {
        Aria2StatusParam status = tellStatus(gid);
        if (status == null || status.getStatus() == null) {
            throw new DbWorldException("Cannot determine aria2 status for GID " + gid);
        }
        if ("active".equals(status.getStatus()) || "complete".equals(status.getStatus())) return;
        if (!"waiting".equals(status.getStatus())) {
            throw new DbWorldException("Cannot start aria2 GID " + gid + ": " + status.getStatus());
        }

        try {
            callRpc("aria2.changePosition", new Object[]{gid, 0, "POS_SET"}, null);
        } catch (DbWorldException e) {
            Aria2StatusParam latest = tellStatus(gid);
            if (latest != null && ("active".equals(latest.getStatus())
                    || "complete".equals(latest.getStatus()))) return;
            throw e;
        }
        JsonNode options = callRpc("aria2.getGlobalOption", new Object[]{}, null);
        String limitText = options.path("max-concurrent-downloads").asText();
        int limit;
        try {
            limit = Integer.parseInt(limitText);
        } catch (NumberFormatException e) {
            throw new DbWorldException("Invalid aria2 max-concurrent-downloads: " + limitText, e);
        }
        Aria2GlobalStat globalStat = getGlobalStat();
        Integer active = globalStat != null ? globalStat.getNumActive() : null;
        if (limit < 1 || active == null || active < 0 || active == Integer.MAX_VALUE) {
            throw new DbWorldException("Invalid aria2 concurrency or active download count");
        }
        int required = Math.max(limit, active + 1);
        if (required > limit) {
            callRpc("aria2.changeGlobalOption",
                    new Object[]{Map.of("max-concurrent-downloads", String.valueOf(required))}, null);
            log.info("Raised aria2 max-concurrent-downloads from {} to {} for GID {}", limit, required, gid);
        }
    }

    // ──────────────────────────────────────────────────────────────────────────
    // Lifecycle management
    // ──────────────────────────────────────────────────────────────────────────

    /** Graceful pause. */
    public void pause(String gid) {
        try {
            String realGid = resolveRealGid(gid);
            callRpc("aria2.pause", new Object[]{realGid}, mappingService.getJobIdByGid(gid));
            log.info("Paused Aria2 GID {} (real GID {})", gid, realGid);
        } catch (Exception e) {
            log.error("pause failed for GID {}", gid, e);
            throw new DbWorldException("pause failed for GID " + gid + ": " + e.getMessage(), e);
        }
    }

    /** Resume a paused download. */
    public void unpause(String gid) {
        try {
            callRpc("aria2.unpause", new Object[]{gid}, mappingService.getJobIdByGid(gid));
            log.info("Unpaused Aria2 GID {}", gid);
        } catch (Exception e) {
            log.error("unpause failed for GID {}", gid, e);
            throw new DbWorldException("unpause failed for GID " + gid + ": " + e.getMessage(), e);
        }
    }

    /**
     * Immediate cancel, idempotent when the GID is already absent. A torrent's metadata GID hands over to the
     * real payload GID (followedBy); removing only the metadata GID left the payload running/seeding,
     * so re-adding the same torrent then failed with "duplicate infohash".
     */
    public void forceRemove(String gid) {
        for (String follower : followersOf(gid)) {
            try {
                callRpc("aria2.forceRemove", new Object[]{follower}, mappingService.getJobIdByGid(gid));
                log.info("Force-removed followed-by GID {} of {}", follower, gid);
            } catch (Exception e) {
                if (!isGidNotFound(e)) log.warn("forceRemove failed for followed-by GID {}: {}", follower, e.getMessage());
            }
        }
        try {
            callRpc("aria2.forceRemove", new Object[]{gid}, mappingService.getJobIdByGid(gid));
            mappingService.removeByGid(gid);
            log.info("Force-removed Aria2 GID {}", gid);
        } catch (Exception e) {
            if (isGidNotFound(e)) {
                log.debug("forceRemove skipped for missing GID {}", gid);
                mappingService.removeByGid(gid);
                return;
            }
            log.error("forceRemove failed for GID {}", gid, e);
            throw new DbWorldException("forceRemove failed for GID " + gid + ": " + e.getMessage(), e);
        }
    }

    /**
     * Drop a stopped download (and its followers) from aria2's result list so the same URI/torrent
     * can be added again cleanly. Best-effort: a GID that is gone or still stopping is ignored.
     */
    public void removeDownloadResult(String gid) {
        List<String> gids = new java.util.ArrayList<>(followersOf(gid));
        gids.add(gid);
        for (String g : gids) {
            try {
                callRpc("aria2.removeDownloadResult", new Object[]{g}, null);
            } catch (Exception e) {
                log.debug("removeDownloadResult skipped for GID {}: {}", g, e.getMessage());
            }
        }
    }

    private List<String> followersOf(String gid) {
        try {
            Aria2StatusParam s = tellStatus(gid, Aria2StatusKeys.FOLLOWED_BY_KEY);
            if (s != null && s.getFollowedBy() != null) return s.getFollowedBy();
        } catch (Exception e) {
            log.debug("Could not read followedBy for GID {}: {}", gid, e.getMessage());
        }
        return List.of();
    }

    // ──────────────────────────────────────────────────────────────────────────
    // Utility
    // ──────────────────────────────────────────────────────────────────────────

    /**
     * Torrent metadata downloads have a fake GID that transitions to the real one.
     * This resolves the real GID via the followedBy field.
     */
    public String resolveRealGid(String maybeMetaGid) {
        try {
            Aria2StatusParam s = tellStatus(maybeMetaGid, Aria2StatusKeys.FOLLOWED_BY_KEY);
            if (s.getFollowedBy() != null && !s.getFollowedBy().isEmpty()) {
                String real = s.getFollowedBy().get(0);
                log.info("Resolved metadata GID {} → real GID {}", maybeMetaGid, real);
                return real;
            }
        } catch (Exception e) {
            log.warn("Could not resolve real GID for {}: {}", maybeMetaGid, e.getMessage());
        }
        return maybeMetaGid;
    }

    public Aria2GlobalStat getGlobalStat() {
        try {
            JsonNode result = callRpc("aria2.getGlobalStat", new Object[]{}, null);
            return responseMapper.mapToGlobalStat(result);
        } catch (Exception e) {
            log.warn("getGlobalStat failed: {}", e.getMessage(), e);
            throw new DbWorldException("getGlobalStat failed: " + e.getMessage(), e);
        }
    }

    public Aria2Version getVersion() {
        JsonNode result = callRpc("aria2.getVersion", new Object[]{}, null);
        return responseMapper.mapToVersion(result);
    }

    // ──────────────────────────────────────────────────────────────────────────
    // Private RPC plumbing
    // ──────────────────────────────────────────────────────────────────────────

    private JsonNode callRpc(String method, Object[] rawParams, String jobId) {
        ObjectNode request = buildRequest(method, rawParams);
        try {
            HttpHeaders headers = new HttpHeaders();
            headers.setContentType(MediaType.APPLICATION_JSON);
            HttpEntity<String> entity = new HttpEntity<>(request.toString(), headers);
            ResponseEntity<String> response = restTemplate.exchange(
                    aria2RpcUrl, HttpMethod.POST, entity, String.class);

            String body = response.getBody();
            if (body == null) throw new DbWorldException("Empty response from Aria2 RPC");

            ObjectNode resp = (ObjectNode) objectMapper.readTree(body);
            JsonNode result = extractResult(resp);
            handlePostRpcActions(method, jobId, result);
            return result;

        } catch (Exception e) {
            Throwable root = ("Self-suppression not permitted".equals(e.getMessage()) && e.getCause() != null)
                    ? e.getCause() : e;
            // Connection refused / unreachable means aria2 isn't running. Logging
            // the full stack on every poll dominates the log file; a compact
            // WARN at this layer + the caller's own throttled WARN is enough.
            // Other errors (timeouts, malformed responses, auth) keep the stack.
            if (("aria2.forceRemove".equals(method) || "aria2.removeDownloadResult".equals(method))
                    && isGidNotFound(root)) {
                log.debug("RPC cleanup skipped for missing GID: method={}, jobId={}", method, jobId);
            } else if (isAria2Unreachable(root)) {
                log.warn("Aria2 RPC unreachable — method={}, jobId={}: {}",
                        method, jobId, root.getMessage());
            } else {
                log.error("RPC call failed — method={}, jobId={}", method, jobId, root);
            }
            throw new DbWorldException("RPC call failed [" + method + "]: " + root.getMessage(), root);
        }
    }

    private static boolean isAria2Unreachable(Throwable t) {
        for (Throwable cur = t; cur != null; cur = cur.getCause()) {
            if (cur instanceof java.net.ConnectException) return true;
            if (cur instanceof java.net.SocketTimeoutException) return true;
            if (cur instanceof java.net.UnknownHostException) return true;
        }
        return false;
    }

    private ObjectNode buildAndSend(ObjectNode request) throws Exception {
        HttpHeaders headers = new HttpHeaders();
        headers.setContentType(MediaType.APPLICATION_JSON);
        HttpEntity<String> entity = new HttpEntity<>(request.toString(), headers);
        ResponseEntity<String> response = restTemplate.postForEntity(aria2RpcUrl, entity, String.class);
        if (response.getStatusCode().is2xxSuccessful() && response.getBody() != null) {
            return (ObjectNode) objectMapper.readTree(response.getBody());
        }
        throw new DbWorldException("HTTP " + response.getStatusCode() + " from Aria2 RPC");
    }

    private ObjectNode buildRequest(String method, Object[] rawParams) {
        ObjectNode req = objectMapper.createObjectNode();
        req.put("jsonrpc", "2.0");
        req.put("id", "1");
        req.put("method", method);
        ArrayNode params = req.putArray("params");
        params.add("token:" + secretToken);
        for (Object p : rawParams) {
            params.add(objectMapper.valueToTree(p));
        }
        return req;
    }

    private ObjectNode buildTellStatusRequest(String method, String gid, Set<String> keys) {
        ObjectNode req = objectMapper.createObjectNode();
        req.put("jsonrpc", "2.0");
        req.put("id", "ts-" + gid);
        req.put("method", method);
        ArrayNode params = req.putArray("params");
        params.add("token:" + secretToken);
        params.add(gid);
        if (keys != null && !keys.isEmpty()) {
            ArrayNode keysArr = params.addArray();
            keys.forEach(keysArr::add);
        }
        return req;
    }

    private JsonNode extractResult(ObjectNode response) {
        if (response.has("error")) {
            JsonNode error = response.get("error");
            String message = error.path("message").asText(error.toString());
            if (isMissingGidError(error)) {
                throw new MissingGidException(message);
            }
            throw new DbWorldException("Aria2 RPC error: " + message);
        }
        if (!response.has("result")) {
            throw new DbWorldException("Missing 'result' in Aria2 response");
        }
        return response.get("result");
    }

    private void handlePostRpcActions(String method, String jobId, JsonNode result) {
        if (DOWNLOAD_START_METHODS.contains(method) && result.isTextual() && jobId != null) {
            String gid = result.asText();
            mappingService.addMapping(jobId, gid);
            log.debug("Mapped jobId {} ↔ GID {}", jobId, gid);
        }
    }

    private Aria2StatusParam errorStatus(String gid, String message) {
        Aria2StatusParam s = new Aria2StatusParam();
        s.setGid(gid);
        s.setStatus("error");
        s.setErrorMessage(message);
        s.setErrorCode(-1);
        return s;
    }

    private boolean isGidNotFound(Throwable throwable) {
        Throwable current = throwable;
        while (current != null) {
            if (current instanceof MissingGidException) {
                return true;
            }
            if (current instanceof HttpClientErrorException httpError
                    && httpError.getStatusCode().value() == 400) {
                try {
                    JsonNode response = objectMapper.readTree(httpError.getResponseBodyAsString());
                    if (response != null && isMissingGidError(response.path("error"))) return true;
                } catch (JacksonException e) {
                    // An invalid error body is not an expected cleanup response.
                    return false;
                }
            }
            current = current.getCause();
        }
        return false;
    }

    private static boolean isMissingGidError(JsonNode error) {
        return error.path("code").isIntegralNumber() && error.path("code").asInt() == 1
                && error.path("message").asText().matches("GID [0-9a-fA-F]{16} is not found");
    }

    private static final class MissingGidException extends DbWorldException {
        private MissingGidException(String message) {
            super("Aria2 RPC error: " + message);
        }
    }
}
