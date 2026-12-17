package com.agentworkspace.agent.acp;

import com.agentworkspace.agent.domain.AgentCapabilities;
import com.agentworkspace.agent.domain.AgentEventListener;
import com.agentworkspace.agent.domain.AgentSessionConfig;
import com.agentworkspace.agent.domain.AgentSessionHandle;
import com.agentworkspace.agent.domain.CodingAgentClient;
import com.agentworkspace.agent.domain.PermissionRequest;
import com.agentworkspace.agent.domain.PermissionResponse;
import com.agentworkspace.event.domain.EventType;
import java.time.Duration;
import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.concurrent.CompletableFuture;
import java.util.concurrent.ConcurrentHashMap;
import java.util.concurrent.TimeUnit;
import java.util.concurrent.atomic.AtomicReference;
import lombok.RequiredArgsConstructor;
import lombok.extern.slf4j.Slf4j;
import org.springframework.stereotype.Component;
import tools.jackson.core.type.TypeReference;
import tools.jackson.databind.JsonNode;
import tools.jackson.databind.ObjectMapper;

/**
 * Antigravity CLI adapter speaking ACP (JSON-RPC 2.0 over NDJSON) via the Sandbox WS Bridge.
 */
@Slf4j
@Component
@RequiredArgsConstructor
public class AntigravityAcpAdapter implements CodingAgentClient {

    public static final String PROVIDER = "ANTIGRAVITY";
    private static final Duration HANDSHAKE_TIMEOUT = Duration.ofSeconds(30);
    private static final Duration PROMPT_TIMEOUT = Duration.ofMinutes(15);

    private final SandboxWsTransport transport;
    private final ObjectMapper objectMapper;

    private final ConcurrentHashMap<String, ActiveAcpSession> activeSessions = new ConcurrentHashMap<>();
    private final AtomicReference<AgentCapabilities> lastDiscoveredCapabilities =
            new AtomicReference<>(AgentCapabilities.none());

    @Override
    public String providerName() {
        return PROVIDER;
    }

    @Override
    public AgentCapabilities getCapabilities() {
        return lastDiscoveredCapabilities.get();
    }

    @Override
    public AgentSessionHandle startSession(final AgentSessionConfig config, final AgentEventListener listener) {
        final ActiveAcpSession active = openAndInitialize(config, listener);
        try {
            final Map<String, Object> newParams = new LinkedHashMap<>();
            newParams.put("cwd", config.workspacePath());
            newParams.put("mcpServers", List.of());

            final JsonNode newResult = active.rpcClient()
                    .sendRequest("session/new", newParams, HANDSHAKE_TIMEOUT)
                    .get(HANDSHAKE_TIMEOUT.toMillis(), TimeUnit.MILLISECONDS);

            final String externalSessionId = newResult.path("sessionId").asString("");
            if (externalSessionId.isBlank()) {
                throw new IllegalStateException("ACP session/new response did not include sessionId");
            }

            final Map<String, Object> metadata = extractSessionMetadata(newResult);
            final AgentSessionHandle handle = new AgentSessionHandle(
                    config.sessionId(),
                    PROVIDER,
                    externalSessionId,
                    active.pidFuture().getNow(null),
                    active.capabilities(),
                    metadata
            );
            active.bindExternalSessionId(externalSessionId);
            activeSessions.put(config.sessionId(), active);

            if (config.initialPrompt() != null && !config.initialPrompt().isBlank()) {
                dispatchPromptAsync(active, externalSessionId, config.initialPrompt());
            }

            return handle;
        } catch (final Exception ex) {
            safeCleanup(config.sessionId(), active);
            if (ex instanceof InterruptedException) {
                Thread.currentThread().interrupt();
            }
            throw new IllegalStateException("Failed to start Antigravity ACP session " + config.sessionId(), ex);
        }
    }

    @Override
    public void sendMessage(final AgentSessionHandle session, final String message) {
        final ActiveAcpSession active = requireActiveSession(session.sessionId());
        final String externalId = session.externalSessionId() != null
                ? session.externalSessionId()
                : active.externalSessionId();
        dispatchPromptAsync(active, externalId, message);
    }

    @Override
    public void cancel(final AgentSessionHandle session) {
        final ActiveAcpSession active = activeSessions.get(session.sessionId());
        if (active == null) {
            return;
        }
        try {
            final String externalId = session.externalSessionId() != null
                    ? session.externalSessionId()
                    : active.externalSessionId();
            if (externalId != null && !externalId.isBlank()) {
                active.rpcClient().sendNotification("session/cancel", Map.of("sessionId", externalId));
            }
        } catch (final Exception ex) {
            log.warn("Failed to send session/cancel for session {}: {}", session.sessionId(), ex.getMessage());
        }
        try {
            active.connection().sendKill();
        } catch (final Exception ex) {
            log.debug("Failed to send kill frame for session {}: {}", session.sessionId(), ex.getMessage());
        }
    }

    @Override
    public AgentSessionHandle resumeSession(
            final AgentSessionConfig config,
            final String externalSessionId,
            final AgentEventListener listener
    ) {
        if (externalSessionId == null || externalSessionId.isBlank()) {
            throw new IllegalArgumentException("externalSessionId is required to resume a session");
        }
        final ActiveAcpSession active = openAndInitialize(config, listener);
        if (!active.capabilities().supportsResume()) {
            safeCleanup(config.sessionId(), active);
            throw new UnsupportedOperationException("Agent does not support resume");
        }
        try {
            final Map<String, Object> loadParams = new LinkedHashMap<>();
            loadParams.put("sessionId", externalSessionId);
            loadParams.put("cwd", config.workspacePath());
            loadParams.put("mcpServers", List.of());

            final JsonNode loadResult = active.rpcClient()
                    .sendRequest("session/load", loadParams, HANDSHAKE_TIMEOUT)
                    .get(HANDSHAKE_TIMEOUT.toMillis(), TimeUnit.MILLISECONDS);

            final Map<String, Object> metadata = extractSessionMetadata(loadResult);
            active.bindExternalSessionId(externalSessionId);
            activeSessions.put(config.sessionId(), active);

            return new AgentSessionHandle(
                    config.sessionId(),
                    PROVIDER,
                    externalSessionId,
                    active.pidFuture().getNow(null),
                    active.capabilities(),
                    metadata
            );
        } catch (final Exception ex) {
            safeCleanup(config.sessionId(), active);
            if (ex instanceof InterruptedException) {
                Thread.currentThread().interrupt();
            }
            throw new IllegalStateException("Failed to resume Antigravity ACP session " + config.sessionId(), ex);
        }
    }

    @Override
    public void respondToPermission(final AgentSessionHandle session, final PermissionResponse response) {
        final ActiveAcpSession active = requireActiveSession(session.sessionId());
        final Map<String, Object> outcome = new LinkedHashMap<>();
        if (response.isAllowed()) {
            outcome.put("outcome", "selected");
            outcome.put("optionId", response.optionId() != null ? response.optionId() : "allow");
        } else if (response.optionId() != null && !response.optionId().isBlank()) {
            outcome.put("outcome", "selected");
            outcome.put("optionId", response.optionId());
        } else {
            outcome.put("outcome", "cancelled");
        }
        active.rpcClient().sendServerResponse(response.requestId(), Map.of("outcome", outcome));
    }

    @Override
    public void close(final AgentSessionHandle session) {
        final ActiveAcpSession active = activeSessions.remove(session.sessionId());
        if (active != null) {
            safeCleanup(session.sessionId(), active);
        }
    }

    private ActiveAcpSession openAndInitialize(final AgentSessionConfig config, final AgentEventListener listener) {
        final CompletableFuture<Long> pidFuture = new CompletableFuture<>();
        final AtomicReference<AcpJsonRpcClient> rpcRef = new AtomicReference<>();

        final SandboxWsTransport.BridgeListener bridgeListener = new SandboxWsTransport.BridgeListener() {
            @Override
            public void onStarted(final long pid) {
                if (pid > 0) {
                    pidFuture.complete(pid);
                }
            }

            @Override
            public void onStdout(final String line) {
                final AcpJsonRpcClient rpc = rpcRef.get();
                if (rpc != null) {
                    rpc.handleIncomingLine(line);
                }
            }

            @Override
            public void onStderr(final String line) {
                listener.onTerminalOutput("stderr", line);
            }

            @Override
            public void onExit(final Integer code, final String signal) {
                activeSessions.remove(config.sessionId());
                final AcpJsonRpcClient rpc = rpcRef.get();
                if (rpc != null) {
                    rpc.failAllPending(new IllegalStateException(
                            "ACP process exited (code=" + code + ", signal=" + signal + ")"));
                }
                listener.onProcessExit(code, signal);
            }

            @Override
            public void onError(final String message, final Throwable cause) {
                listener.onError("ACP_TRANSPORT_ERROR", message, cause);
            }
        };

        final SandboxWsTransport.Connection connection = transport.open(
                config.sessionId(),
                config.workspacePath(),
                bridgeListener
        );

        final AcpJsonRpcClient rpcClient = new AcpJsonRpcClient(
                objectMapper,
                connection::sendStdin,
                (method, params) -> handleNotification(method, params, listener),
                (requestId, method, params) -> handleServerRequest(requestId, method, params, listener, rpcRef.get())
        );
        rpcRef.set(rpcClient);

        try {
            // Brief wait for started frame to capture pid if it arrives immediately
            try {
                pidFuture.get(2, TimeUnit.SECONDS);
            } catch (final Exception ignored) {
                // PID may arrive slightly later or be absent; non-fatal
            }

            final Map<String, Object> initParams = new LinkedHashMap<>();
            initParams.put("protocolVersion", 1);
            initParams.put("clientCapabilities", Map.of(
                    "fs", Map.of("readTextFile", false, "writeTextFile", false),
                    "terminal", false
            ));
            initParams.put("clientInfo", Map.of(
                    "name", "agent-workspace-backend",
                    "version", "0.1.0"
            ));

            final JsonNode initResult = rpcClient
                    .sendRequest("initialize", initParams, HANDSHAKE_TIMEOUT)
                    .get(HANDSHAKE_TIMEOUT.toMillis(), TimeUnit.MILLISECONDS);

            final AgentCapabilities capabilities = parseCapabilities(initResult);
            lastDiscoveredCapabilities.set(capabilities);

            return new ActiveAcpSession(connection, rpcClient, pidFuture, capabilities, listener);
        } catch (final Exception ex) {
            rpcClient.failAllPending(ex);
            connection.close();
            if (ex instanceof InterruptedException) {
                Thread.currentThread().interrupt();
            }
            throw new IllegalStateException("ACP initialize handshake failed for session " + config.sessionId(), ex);
        }
    }

    AgentCapabilities parseCapabilities(final JsonNode initResult) {
        if (initResult == null || initResult.isNull()) {
            return AgentCapabilities.none();
        }
        final JsonNode agentCaps = initResult.path("agentCapabilities");
        final JsonNode sessionCaps = agentCaps.path("sessionCapabilities");

        final boolean supportsResume = agentCaps.path("loadSession").asBoolean(false)
                || agentCaps.path("load_session").asBoolean(false)
                || (sessionCaps.isObject() && (sessionCaps.has("resume") || sessionCaps.has("load")));
        final boolean supportsFork = sessionCaps.isObject() && sessionCaps.has("fork");

        // ACP protocol natively supports streaming notifications, cancellation, and permission requests
        return new AgentCapabilities(supportsResume, supportsFork, true, true, true);
    }

    private void dispatchPromptAsync(
            final ActiveAcpSession active,
            final String externalSessionId,
            final String text
    ) {
        Thread.ofVirtual().name("acp-prompt-" + externalSessionId).start(() -> {
            try {
                final Map<String, Object> params = new LinkedHashMap<>();
                params.put("sessionId", externalSessionId);
                params.put("prompt", List.of(Map.of("type", "text", "text", text)));

                final JsonNode result = active.rpcClient()
                        .sendRequest("session/prompt", params, PROMPT_TIMEOUT)
                        .get(PROMPT_TIMEOUT.toMillis(), TimeUnit.MILLISECONDS);

                final String stopReason = result != null ? result.path("stopReason").asString("end_turn") : "end_turn";
                final Map<String, Object> usage = (result != null && result.hasNonNull("usage"))
                        ? toMap(result.get("usage"))
                        : Map.of();
                active.listener().onTurnCompleted(stopReason, usage);
            } catch (final Exception ex) {
                if (ex instanceof InterruptedException) {
                    Thread.currentThread().interrupt();
                }
                if (!active.connection().isClosed()) {
                    log.warn("ACP session/prompt failed for externalSessionId={}: {}",
                            externalSessionId, ex.getMessage());
                    active.listener().onError("ACP_PROMPT_ERROR", ex.getMessage(), ex);
                }
            }
        });
    }

    void handleNotification(
            final String method,
            final JsonNode params,
            final AgentEventListener listener
    ) {
        if (!"session/update".equals(method) || params == null) {
            log.debug("Ignoring ACP notification method={}", method);
            return;
        }
        final JsonNode update = params.path("update");
        if (update.isMissingNode() || update.isNull()) {
            return;
        }
        final String kind = update.path("sessionUpdate").asString("unknown");
        final Map<String, Object> rawMap = toMap(params);

        switch (kind) {
            case "agent_message_chunk" -> {
                final String text = update.path("content").path("text").asString("");
                final String messageId = update.path("messageId").asString("");
                final Map<String, Object> payload = new LinkedHashMap<>();
                payload.put("text", text);
                if (!messageId.isBlank()) {
                    payload.put("messageId", messageId);
                }
                payload.put("chunk", true);
                listener.onEvent(EventType.AGENT_MESSAGE, payload, rawMap);
            }
            case "tool_call", "tool_call_update" -> {
                final Map<String, Object> payload = new LinkedHashMap<>();
                payload.put("toolCallId", update.path("toolCallId").asString(""));
                payload.put("title", update.path("title").asString(update.path("name").asString("Tool activity")));
                payload.put("status", update.path("status").asString("IN_PROGRESS"));
                payload.put("kind", update.path("kind").asString("tool"));
                listener.onEvent(EventType.TOOL_ACTIVITY, payload, rawMap);
            }
            case "file_changed", "file_update" -> {
                final Map<String, Object> payload = new LinkedHashMap<>();
                payload.put("path", update.path("path").asString(""));
                payload.put("action", update.path("action").asString("MODIFIED"));
                listener.onEvent(EventType.FILE_CHANGED, payload, rawMap);
            }
            case "terminal_output", "command_output" -> {
                final String line = update.path("output").asString(update.path("text").asString(""));
                listener.onTerminalOutput("stdout", line);
            }
            case "session_info_update" -> {
                final Map<String, Object> payload = new LinkedHashMap<>();
                payload.put("kind", kind);
                payload.put("title", update.path("title").asString(""));
                listener.onEvent(EventType.AGENT_THOUGHT_OR_PROGRESS, payload, rawMap);
            }
            case "usage_update" -> {
                final Map<String, Object> payload = new LinkedHashMap<>();
                payload.put("kind", kind);
                if (update.hasNonNull("used")) {
                    payload.put("used", update.get("used").asLong());
                }
                if (update.hasNonNull("size")) {
                    payload.put("size", update.get("size").asLong());
                }
                listener.onEvent(EventType.AGENT_THOUGHT_OR_PROGRESS, payload, rawMap);
            }
            default -> {
                // Gracefully tolerate unknown or informational sessionUpdate kinds (e.g., available_commands_update)
                final Map<String, Object> payload = new LinkedHashMap<>();
                payload.put("kind", kind);
                if (update.path("content").hasNonNull("text")) {
                    payload.put("text", update.path("content").path("text").asString(""));
                }
                listener.onEvent(EventType.AGENT_THOUGHT_OR_PROGRESS, payload, rawMap);
            }
        }
    }

    void handleServerRequest(
            final String requestId,
            final String method,
            final JsonNode params,
            final AgentEventListener listener
    ) {
        handleServerRequest(requestId, method, params, listener, null);
    }

    void handleServerRequest(
            final String requestId,
            final String method,
            final JsonNode params,
            final AgentEventListener listener,
            final AcpJsonRpcClient rpcClient
    ) {
        if ("session/request_permission".equals(method)) {
            final JsonNode toolCall = params != null ? params.path("toolCall") : null;
            final String title = toolCall != null
                    ? toolCall.path("title").asString("Permission requested")
                    : "Permission requested";
            final String toolName = toolCall != null
                    ? toolCall.path("kind").asString("tool")
                    : "tool";
            final String description = params != null
                    ? params.path("description").asString(title)
                    : title;

            final List<PermissionRequest.PermissionOption> options = new ArrayList<>();
            if (params != null && params.has("options") && params.get("options").isArray()) {
                for (final JsonNode opt : params.get("options")) {
                    options.add(new PermissionRequest.PermissionOption(
                            opt.path("optionId").asString(""),
                            opt.path("name").asString(opt.path("label").asString("Option")),
                            opt.path("kind").asString("allow_once")
                    ));
                }
            }

            listener.onPermissionRequest(new PermissionRequest(
                    requestId,
                    title,
                    description,
                    toolName,
                    options,
                    toMap(params)
            ));
        } else {
            log.warn("Unhandled ACP server-initiated request method={} id={}", method, requestId);
            if (rpcClient != null) {
                try {
                    rpcClient.sendServerError(requestId, -32601, "Unsupported method: " + method);
                } catch (final RuntimeException ex) {
                    log.warn("Failed to send JSON-RPC error for unhandled server request id={}", requestId, ex);
                }
            }
        }
    }

    private ActiveAcpSession requireActiveSession(final String sessionId) {
        final ActiveAcpSession active = activeSessions.get(sessionId);
        if (active == null) {
            throw new IllegalStateException("No active ACP connection for session " + sessionId);
        }
        return active;
    }

    private void safeCleanup(final String sessionId, final ActiveAcpSession active) {
        activeSessions.remove(sessionId);
        active.rpcClient().failAllPending(new IllegalStateException("Session closed: " + sessionId));
        active.connection().close();
    }

    private Map<String, Object> extractSessionMetadata(final JsonNode result) {
        if (result == null || result.isNull()) {
            return Map.of();
        }
        final Map<String, Object> metadata = new LinkedHashMap<>();
        if (result.hasNonNull("models")) {
            metadata.put("models", toMap(result.get("models")));
        }
        if (result.hasNonNull("modes")) {
            metadata.put("modes", toMap(result.get("modes")));
        }
        return metadata;
    }

    private Map<String, Object> toMap(final JsonNode node) {
        if (node == null || node.isNull() || node.isMissingNode()) {
            return Map.of();
        }
        try {
            return objectMapper.convertValue(node, new TypeReference<Map<String, Object>>() {
            });
        } catch (final Exception ex) {
            return Map.of("raw", node.toString());
        }
    }

    private static final class ActiveAcpSession {
        private final SandboxWsTransport.Connection connection;
        private final AcpJsonRpcClient rpcClient;
        private final CompletableFuture<Long> pidFuture;
        private final AgentCapabilities capabilities;
        private final AgentEventListener listener;
        private volatile String externalSessionId;

        private ActiveAcpSession(
                final SandboxWsTransport.Connection connection,
                final AcpJsonRpcClient rpcClient,
                final CompletableFuture<Long> pidFuture,
                final AgentCapabilities capabilities,
                final AgentEventListener listener
        ) {
            this.connection = connection;
            this.rpcClient = rpcClient;
            this.pidFuture = pidFuture;
            this.capabilities = capabilities;
            this.listener = listener;
        }

        SandboxWsTransport.Connection connection() {
            return connection;
        }

        AcpJsonRpcClient rpcClient() {
            return rpcClient;
        }

        CompletableFuture<Long> pidFuture() {
            return pidFuture;
        }

        AgentCapabilities capabilities() {
            return capabilities;
        }

        AgentEventListener listener() {
            return listener;
        }

        String externalSessionId() {
            return externalSessionId;
        }

        void bindExternalSessionId(final String id) {
            this.externalSessionId = id;
        }
    }
}
