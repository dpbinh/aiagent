package com.agentworkspace.agent.acp;

import com.agentworkspace.common.config.AppProperties;
import java.io.IOException;
import java.net.URI;
import java.net.URLEncoder;
import java.net.http.HttpClient;
import java.net.http.HttpRequest;
import java.net.http.HttpResponse;
import java.net.http.WebSocket;
import java.nio.charset.StandardCharsets;
import java.time.Duration;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.concurrent.CompletableFuture;
import java.util.concurrent.CompletionStage;
import java.util.concurrent.TimeUnit;
import java.util.concurrent.atomic.AtomicBoolean;
import java.util.concurrent.locks.ReentrantLock;
import lombok.extern.slf4j.Slf4j;
import org.springframework.stereotype.Component;
import tools.jackson.core.type.TypeReference;
import tools.jackson.databind.JsonNode;
import tools.jackson.databind.ObjectMapper;

/**
 * Transport client for the Sandbox ACP Bridge (WebSocket for live JSON-RPC stdio streaming
 * and HTTP for process listing and forced termination).
 */
@Slf4j
@Component
public class SandboxWsTransport {

    private static final Duration CONNECT_TIMEOUT = Duration.ofSeconds(15);
    private static final Duration HTTP_TIMEOUT = Duration.ofSeconds(10);

    private final AppProperties appProperties;
    private final ObjectMapper objectMapper;
    private final HttpClient httpClient;

    public SandboxWsTransport(final AppProperties appProperties, final ObjectMapper objectMapper) {
        this.appProperties = appProperties;
        this.objectMapper = objectMapper;
        this.httpClient = HttpClient.newBuilder()
                .connectTimeout(CONNECT_TIMEOUT)
                .build();
    }

    public Connection open(final String sessionId, final String cwd, final BridgeListener listener) {
        final String baseWsUrl = stripTrailingSlash(appProperties.sandbox().wsUrl());
        final String encodedSession = URLEncoder.encode(sessionId, StandardCharsets.UTF_8);
        final String encodedCwd = URLEncoder.encode(cwd, StandardCharsets.UTF_8);
        final URI uri = URI.create(baseWsUrl + "/acp/" + encodedSession + "?cwd=" + encodedCwd);

        log.info("Opening Sandbox ACP WebSocket for session {} -> {}", sessionId, uri);

        final BridgeWsListener wsListener = new BridgeWsListener(sessionId, objectMapper, listener);
        try {
            final WebSocket webSocket = httpClient.newWebSocketBuilder()
                    .connectTimeout(CONNECT_TIMEOUT)
                    .buildAsync(uri, wsListener)
                    .get(CONNECT_TIMEOUT.toMillis(), TimeUnit.MILLISECONDS);
            return new Connection(sessionId, webSocket, objectMapper);
        } catch (final Exception ex) {
            if (ex instanceof InterruptedException) {
                Thread.currentThread().interrupt();
            }
            throw new IllegalStateException("Failed to connect to Sandbox ACP Bridge for session " + sessionId, ex);
        }
    }

    public List<SandboxProcessInfo> listProcesses() {
        final String baseHttpUrl = stripTrailingSlash(appProperties.sandbox().httpUrl());
        final HttpRequest request = HttpRequest.newBuilder()
                .uri(URI.create(baseHttpUrl + "/processes"))
                .timeout(HTTP_TIMEOUT)
                .GET()
                .build();
        try {
            final HttpResponse<String> response = httpClient.send(request, HttpResponse.BodyHandlers.ofString());
            if (response.statusCode() < 200 || response.statusCode() >= 300) {
                throw new IllegalStateException("Sandbox GET /processes returned HTTP " + response.statusCode());
            }
            return objectMapper.readValue(response.body(), new TypeReference<List<SandboxProcessInfo>>() {
            });
        } catch (final IOException ex) {
            throw new IllegalStateException("Failed to query Sandbox GET /processes", ex);
        } catch (final InterruptedException ex) {
            Thread.currentThread().interrupt();
            throw new IllegalStateException("Interrupted while querying Sandbox GET /processes", ex);
        }
    }

    public void terminateProcess(final String sessionId) {
        final String baseHttpUrl = stripTrailingSlash(appProperties.sandbox().httpUrl());
        final String encodedSession = URLEncoder.encode(sessionId, StandardCharsets.UTF_8);
        final HttpRequest request = HttpRequest.newBuilder()
                .uri(URI.create(baseHttpUrl + "/processes/" + encodedSession))
                .timeout(HTTP_TIMEOUT)
                .DELETE()
                .build();
        try {
            final HttpResponse<String> response = httpClient.send(request, HttpResponse.BodyHandlers.ofString());
            if (response.statusCode() >= 400 && response.statusCode() != 404) {
                log.warn("Sandbox DELETE /processes/{} returned HTTP {}: {}",
                        sessionId, response.statusCode(), response.body());
            }
        } catch (final IOException ex) {
            log.warn("Failed to invoke Sandbox DELETE /processes/{}: {}", sessionId, ex.getMessage());
        } catch (final InterruptedException ex) {
            Thread.currentThread().interrupt();
            log.warn("Interrupted while invoking Sandbox DELETE /processes/{}", sessionId);
        }
    }

    private String stripTrailingSlash(final String url) {
        if (url != null && url.endsWith("/")) {
            return url.substring(0, url.length() - 1);
        }
        return url;
    }

    public interface BridgeListener {
        void onStarted(long pid);

        void onStdout(String line);

        void onStderr(String line);

        void onExit(Integer code, String signal);

        void onError(String message, Throwable cause);
    }

    public static final class Connection implements AutoCloseable {

        private final String sessionId;
        private final WebSocket webSocket;
        private final ObjectMapper objectMapper;
        private final AtomicBoolean closed = new AtomicBoolean(false);
        private final ReentrantLock sendLock = new ReentrantLock();

        Connection(final String sessionId, final WebSocket webSocket, final ObjectMapper objectMapper) {
            this.sessionId = sessionId;
            this.webSocket = webSocket;
            this.objectMapper = objectMapper;
        }

        public void sendStdin(final String line) {
            final Map<String, Object> frame = new LinkedHashMap<>();
            frame.put("type", "stdin");
            frame.put("data", line);
            sendFrame(frame);
        }

        public void sendKill() {
            sendFrame(Map.of("type", "kill"));
        }

        public boolean isClosed() {
            return closed.get();
        }

        @Override
        public void close() {
            if (closed.compareAndSet(false, true)) {
                try {
                    webSocket.sendClose(WebSocket.NORMAL_CLOSURE, "Session closed")
                            .orTimeout(3, TimeUnit.SECONDS)
                            .exceptionally(ignored -> null);
                } catch (final Exception ex) {
                    log.debug("Ignoring WS close error for session {}: {}", sessionId, ex.getMessage());
                }
            }
        }

        private void sendFrame(final Map<String, Object> frame) {
            if (closed.get()) {
                throw new IllegalStateException("Sandbox WS connection is already closed for session " + sessionId);
            }
            final String json = objectMapper.writeValueAsString(frame);
            sendLock.lock();
            try {
                webSocket.sendText(json, true).join();
            } finally {
                sendLock.unlock();
            }
        }
    }

    private static final class BridgeWsListener implements WebSocket.Listener {

        private final String sessionId;
        private final ObjectMapper objectMapper;
        private final BridgeListener listener;
        private final StringBuilder textBuffer = new StringBuilder();
        private final AtomicBoolean exitReported = new AtomicBoolean(false);

        private BridgeWsListener(
                final String sessionId,
                final ObjectMapper objectMapper,
                final BridgeListener listener
        ) {
            this.sessionId = sessionId;
            this.objectMapper = objectMapper;
            this.listener = listener;
        }

        @Override
        public void onOpen(final WebSocket webSocket) {
            webSocket.request(1);
        }

        @Override
        public CompletionStage<?> onText(final WebSocket webSocket, final CharSequence data, final boolean last) {
            textBuffer.append(data);
            if (last) {
                final String payload = textBuffer.toString();
                textBuffer.setLength(0);
                dispatchFrame(payload);
            }
            webSocket.request(1);
            return CompletableFuture.completedFuture(null);
        }

        @Override
        public CompletionStage<?> onClose(final WebSocket webSocket, final int statusCode, final String reason) {
            log.info("Sandbox WS closed for session {} (code={}, reason={})", sessionId, statusCode, reason);
            if (exitReported.compareAndSet(false, true)) {
                listener.onExit(null, "WS_CLOSED:" + statusCode);
            }
            return CompletableFuture.completedFuture(null);
        }

        @Override
        public void onError(final WebSocket webSocket, final Throwable error) {
            log.error("Sandbox WS error for session {}", sessionId, error);
            listener.onError("WebSocket transport error: " + error.getMessage(), error);
            if (exitReported.compareAndSet(false, true)) {
                listener.onExit(null, "WS_ERROR");
            }
        }

        private void dispatchFrame(final String payload) {
            try {
                final JsonNode node = objectMapper.readTree(payload);
                final String type = node.path("type").asString("");
                switch (type) {
                    case "started" -> listener.onStarted(node.path("pid").asLong(-1L));
                    case "stdout" -> listener.onStdout(node.path("data").asString(""));
                    case "stderr" -> listener.onStderr(node.path("data").asString(""));
                    case "exit" -> {
                        if (exitReported.compareAndSet(false, true)) {
                            final Integer code = node.hasNonNull("code") ? node.get("code").asInt() : null;
                            final String signal = node.hasNonNull("signal") ? node.get("signal").asString() : null;
                            listener.onExit(code, signal);
                        }
                    }
                    case "error" -> listener.onError(node.path("message").asString("Sandbox bridge error"), null);
                    default -> log.debug("Ignoring unknown sandbox frame type '{}' for session {}", type, sessionId);
                }
            } catch (final Exception ex) {
                log.warn("Failed to parse Sandbox WS frame for session {}: {}", sessionId, ex.getMessage());
            }
        }
    }
}
