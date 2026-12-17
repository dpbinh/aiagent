package com.agentworkspace.agent.acp;

import java.time.Duration;
import java.util.LinkedHashMap;
import java.util.Map;
import java.util.concurrent.CompletableFuture;
import java.util.concurrent.ConcurrentHashMap;
import java.util.concurrent.TimeUnit;
import java.util.concurrent.TimeoutException;
import java.util.concurrent.atomic.AtomicLong;
import java.util.function.BiConsumer;
import java.util.function.Consumer;
import lombok.extern.slf4j.Slf4j;
import tools.jackson.databind.JsonNode;
import tools.jackson.databind.ObjectMapper;

/**
 * Bidirectional JSON-RPC 2.0 client for ACP over NDJSON lines.
 * Supports request/response correlation with timeouts, notifications, and
 * server-initiated requests (such as session/request_permission).
 */
@Slf4j
public class AcpJsonRpcClient {

    public static final Duration DEFAULT_TIMEOUT = Duration.ofSeconds(30);

    private final ObjectMapper objectMapper;
    private final Consumer<String> lineSender;
    private final BiConsumer<String, JsonNode> notificationHandler;
    private final TriConsumer<String, String, JsonNode> serverRequestHandler;

    private final AtomicLong idGenerator = new AtomicLong(1);
    private final ConcurrentHashMap<Long, CompletableFuture<JsonNode>> pendingRequests = new ConcurrentHashMap<>();
    private final ConcurrentHashMap<String, JsonNode> pendingServerRequestIds = new ConcurrentHashMap<>();

    public AcpJsonRpcClient(
            final ObjectMapper objectMapper,
            final Consumer<String> lineSender,
            final BiConsumer<String, JsonNode> notificationHandler,
            final TriConsumer<String, String, JsonNode> serverRequestHandler
    ) {
        this.objectMapper = objectMapper;
        this.lineSender = lineSender;
        this.notificationHandler = notificationHandler;
        this.serverRequestHandler = serverRequestHandler;
    }

    public CompletableFuture<JsonNode> sendRequest(final String method, final Object params) {
        return sendRequest(method, params, DEFAULT_TIMEOUT);
    }

    public CompletableFuture<JsonNode> sendRequest(
            final String method,
            final Object params,
            final Duration timeout
    ) {
        final long id = idGenerator.getAndIncrement();
        final CompletableFuture<JsonNode> future = new CompletableFuture<>();
        pendingRequests.put(id, future);

        final Map<String, Object> frame = new LinkedHashMap<>();
        frame.put("jsonrpc", "2.0");
        frame.put("id", id);
        frame.put("method", method);
        if (params != null) {
            frame.put("params", params);
        }

        try {
            lineSender.accept(objectMapper.writeValueAsString(frame));
        } catch (final Exception ex) {
            pendingRequests.remove(id);
            future.completeExceptionally(ex);
            return future;
        }

        if (timeout != null && !timeout.isZero() && !timeout.isNegative()) {
            future.orTimeout(timeout.toMillis(), TimeUnit.MILLISECONDS)
                    .whenComplete((ignored, error) -> {
                        if (error instanceof TimeoutException) {
                            pendingRequests.remove(id);
                        }
                    });
        }
        return future;
    }

    public void sendNotification(final String method, final Object params) {
        final Map<String, Object> frame = new LinkedHashMap<>();
        frame.put("jsonrpc", "2.0");
        frame.put("method", method);
        if (params != null) {
            frame.put("params", params);
        }
        lineSender.accept(objectMapper.writeValueAsString(frame));
    }

    public void sendServerResponse(final String requestId, final Object result) {
        final JsonNode originalId = pendingServerRequestIds.remove(requestId);
        if (originalId == null) {
            throw new IllegalArgumentException("No pending server request found for id: " + requestId);
        }
        final Map<String, Object> frame = new LinkedHashMap<>();
        frame.put("jsonrpc", "2.0");
        frame.put("id", originalId);
        frame.put("result", result);
        lineSender.accept(objectMapper.writeValueAsString(frame));
    }

    public void sendServerError(final String requestId, final int code, final String message) {
        final JsonNode originalId = pendingServerRequestIds.remove(requestId);
        if (originalId == null) {
            throw new IllegalArgumentException("No pending server request found for id: " + requestId);
        }
        final Map<String, Object> error = new LinkedHashMap<>();
        error.put("code", code);
        error.put("message", message);

        final Map<String, Object> frame = new LinkedHashMap<>();
        frame.put("jsonrpc", "2.0");
        frame.put("id", originalId);
        frame.put("error", error);
        lineSender.accept(objectMapper.writeValueAsString(frame));
    }

    public void handleIncomingLine(final String line) {
        if (line == null || line.isBlank()) {
            return;
        }
        final JsonNode node;
        try {
            node = objectMapper.readTree(line);
        } catch (final Exception ex) {
            log.debug("Ignoring non-JSON stdout line: {}", line);
            return;
        }
        if (node == null || !node.isObject()) {
            return;
        }

        final boolean hasMethod = node.hasNonNull("method");
        final boolean hasId = node.has("id") && !node.get("id").isNull();

        if (!hasMethod && hasId) {
            handleResponse(node);
        } else if (hasMethod && hasId) {
            handleServerRequest(node);
        } else if (hasMethod) {
            handleNotification(node);
        }
    }

    public void failAllPending(final Throwable cause) {
        final Throwable effective = cause != null ? cause : new IllegalStateException("ACP connection closed");
        pendingRequests.forEach((id, future) -> {
            if (pendingRequests.remove(id, future)) {
                future.completeExceptionally(effective);
            }
        });
        pendingServerRequestIds.clear();
    }

    public int pendingRequestCount() {
        return pendingRequests.size();
    }

    public boolean hasPendingServerRequest(final String requestId) {
        return pendingServerRequestIds.containsKey(requestId);
    }

    private void handleResponse(final JsonNode node) {
        final JsonNode idNode = node.get("id");
        final long id = idNode.asLong(-1L);
        final CompletableFuture<JsonNode> future = pendingRequests.remove(id);
        if (future == null) {
            log.debug("Received JSON-RPC response for unknown or expired id={}", idNode);
            return;
        }
        if (node.hasNonNull("error")) {
            final JsonNode err = node.get("error");
            final int code = err.path("code").asInt(-32000);
            final String msg = err.path("message").asString("JSON-RPC error");
            future.completeExceptionally(new AcpRpcException(code, msg, err));
        } else {
            future.complete(node.get("result"));
        }
    }

    private void handleServerRequest(final JsonNode node) {
        final JsonNode idNode = node.get("id");
        final String requestId = idNode.isString() ? idNode.asString() : idNode.toString();
        final String method = node.get("method").asString();
        final JsonNode params = node.get("params");
        pendingServerRequestIds.put(requestId, idNode);
        if (serverRequestHandler != null) {
            serverRequestHandler.accept(requestId, method, params);
        }
    }

    private void handleNotification(final JsonNode node) {
        final String method = node.get("method").asString();
        final JsonNode params = node.get("params");
        if (notificationHandler != null) {
            notificationHandler.accept(method, params);
        }
    }

    @FunctionalInterface
    public interface TriConsumer<A, B, C> {
        void accept(A a, B b, C c);
    }

    public static final class AcpRpcException extends RuntimeException {

        private final int code;
        private final transient JsonNode errorNode;

        public AcpRpcException(final int code, final String message, final JsonNode errorNode) {
            super("ACP JSON-RPC error [" + code + "]: " + message);
            this.code = code;
            this.errorNode = errorNode;
        }

        public int getCode() {
            return code;
        }

        public JsonNode getErrorNode() {
            return errorNode;
        }
    }
}
