package com.agentworkspace.agent.mock;

import com.agentworkspace.agent.domain.AgentCapabilities;
import com.agentworkspace.agent.domain.AgentEventListener;
import com.agentworkspace.agent.domain.AgentSessionConfig;
import com.agentworkspace.agent.domain.AgentSessionHandle;
import com.agentworkspace.agent.domain.CodingAgentClient;
import com.agentworkspace.agent.domain.PermissionRequest;
import com.agentworkspace.agent.domain.PermissionResponse;
import com.agentworkspace.event.domain.EventType;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.UUID;
import java.util.concurrent.CompletableFuture;
import java.util.concurrent.ConcurrentHashMap;
import java.util.concurrent.TimeUnit;
import java.util.concurrent.atomic.AtomicBoolean;
import java.util.concurrent.atomic.AtomicLong;
import lombok.extern.slf4j.Slf4j;
import org.springframework.stereotype.Component;

/**
 * Deterministic mock coding agent adapter for offline development, automated tests,
 * and CI/E2E runs without requiring live Antigravity CLI authentication.
 */
@Slf4j
@Component
public class MockAgentAdapter implements CodingAgentClient {

    public static final String PROVIDER = "MOCK";

    private static final AgentCapabilities MOCK_CAPABILITIES =
            new AgentCapabilities(true, false, true, true, true);

    private final AtomicLong fakePidGenerator = new AtomicLong(40_000L);
    private final ConcurrentHashMap<String, MockSessionState> activeSessions = new ConcurrentHashMap<>();

    @Override
    public String providerName() {
        return PROVIDER;
    }

    @Override
    public AgentCapabilities getCapabilities() {
        return MOCK_CAPABILITIES;
    }

    @Override
    public AgentSessionHandle startSession(final AgentSessionConfig config, final AgentEventListener listener) {
        final String externalSessionId = "mock-" + UUID.randomUUID();
        final long fakePid = fakePidGenerator.incrementAndGet();
        final MockSessionState state = new MockSessionState(config.sessionId(), externalSessionId, listener);
        activeSessions.put(config.sessionId(), state);

        final AgentSessionHandle handle = new AgentSessionHandle(
                config.sessionId(),
                PROVIDER,
                externalSessionId,
                fakePid,
                MOCK_CAPABILITIES,
                Map.of("mode", "mock")
        );

        final String initialPrompt = (config.initialPrompt() != null && !config.initialPrompt().isBlank())
                ? config.initialPrompt()
                : "Working on " + config.taskKey() + ": " + config.taskTitle();
        runSimulatedTurnAsync(state, initialPrompt);
        return handle;
    }

    @Override
    public void sendMessage(final AgentSessionHandle session, final String message) {
        final MockSessionState state = activeSessions.get(session.sessionId());
        if (state == null || state.cancelled.get()) {
            throw new IllegalStateException("Mock session is not active: " + session.sessionId());
        }
        runSimulatedTurnAsync(state, message);
    }

    @Override
    public void cancel(final AgentSessionHandle session) {
        final MockSessionState state = activeSessions.get(session.sessionId());
        if (state != null) {
            state.cancelled.set(true);
            state.pendingPermissions.values().forEach(future -> future.cancel(true));
            state.pendingPermissions.clear();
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
        final long fakePid = fakePidGenerator.incrementAndGet();
        final MockSessionState state = new MockSessionState(config.sessionId(), externalSessionId, listener);
        activeSessions.put(config.sessionId(), state);

        listener.onTerminalOutput("stdout", "[mock-agent] Reconnected to session " + externalSessionId);
        return new AgentSessionHandle(
                config.sessionId(),
                PROVIDER,
                externalSessionId,
                fakePid,
                MOCK_CAPABILITIES,
                Map.of("mode", "mock", "resumed", true)
        );
    }

    @Override
    public void respondToPermission(final AgentSessionHandle session, final PermissionResponse response) {
        final MockSessionState state = activeSessions.get(session.sessionId());
        if (state == null) {
            throw new IllegalStateException("Mock session is not active: " + session.sessionId());
        }
        final CompletableFuture<PermissionResponse> future = state.pendingPermissions.remove(response.requestId());
        if (future != null) {
            future.complete(response);
        }
    }

    @Override
    public void close(final AgentSessionHandle session) {
        final MockSessionState state = activeSessions.remove(session.sessionId());
        if (state != null) {
            state.cancelled.set(true);
            state.pendingPermissions.values().forEach(future -> future.cancel(true));
            state.pendingPermissions.clear();
        }
    }

    private void runSimulatedTurnAsync(final MockSessionState state, final String prompt) {
        Thread.ofVirtual().name("mock-agent-" + state.sessionId).start(() -> {
            try {
                if (state.cancelled.get()) {
                    return;
                }
                final AgentEventListener listener = state.listener;
                final String messageId = "mock-msg-" + UUID.randomUUID();

                listener.onTerminalOutput("stdout", "[mock-agent] Starting turn for prompt: " + truncate(prompt, 120));
                listener.onEvent(
                        EventType.AGENT_THOUGHT_OR_PROGRESS,
                        Map.of("kind", "progress", "text", "Analyzing task context and workspace files..."),
                        Map.of("mock", true, "stage", "analyze")
                );

                sleepBriefly(20);
                if (state.cancelled.get()) {
                    return;
                }

                listener.onEvent(
                        EventType.TOOL_ACTIVITY,
                        Map.of(
                                "toolCallId", "tool-inspect-" + UUID.randomUUID(),
                                "title", "Inspecting workspace repository",
                                "status", "COMPLETED",
                                "kind", "read"
                        ),
                        Map.of("mock", true, "tool", "inspect")
                );

                if (prompt != null && prompt.toLowerCase(Locale.ROOT).contains("permission")) {
                    final String reqId = "perm-" + UUID.randomUUID();
                    final CompletableFuture<PermissionResponse> decisionFuture = new CompletableFuture<>();
                    state.pendingPermissions.put(reqId, decisionFuture);

                    listener.onPermissionRequest(new PermissionRequest(
                            reqId,
                            "Run shell command in workspace",
                            "Mock agent requests permission to execute build verification command.",
                            "shell",
                            List.of(
                                    new PermissionRequest.PermissionOption("allow-once", "Allow once", "allow_once"),
                                    new PermissionRequest.PermissionOption("deny-once", "Deny", "reject_once")
                            ),
                            Map.of("command", "mvn test")
                    ));

                    final PermissionResponse decision = decisionFuture.get(5, TimeUnit.MINUTES);
                    if (state.cancelled.get()) {
                        return;
                    }
                    final String outcomeText = decision.isAllowed()
                            ? "Permission approved. Proceeding with requested action."
                            : "Permission denied. Skipping restricted command.";
                    listener.onTerminalOutput("stdout", "[mock-agent] " + outcomeText);
                    listener.onEvent(
                            EventType.AGENT_MESSAGE,
                            Map.of("messageId", messageId, "text", outcomeText, "chunk", false),
                            Map.of("mock", true, "permissionOutcome", decision.decision())
                    );
                    listener.onTurnCompleted("end_turn", Map.of("totalTokens", 128));
                    return;
                }

                sleepBriefly(20);
                if (state.cancelled.get()) {
                    return;
                }

                listener.onEvent(
                        EventType.AGENT_MESSAGE,
                        Map.of(
                                "messageId", messageId,
                                "text", "I have reviewed your request: \"" + truncate(prompt, 160) + "\". ",
                                "chunk", true
                        ),
                        Map.of("mock", true, "chunkIndex", 0)
                );

                sleepBriefly(20);
                if (state.cancelled.get()) {
                    return;
                }

                listener.onEvent(
                        EventType.AGENT_MESSAGE,
                        Map.of(
                                "messageId", messageId,
                                "text", "Ready for your next instruction or review.",
                                "chunk", true
                        ),
                        Map.of("mock", true, "chunkIndex", 1)
                );

                listener.onTerminalOutput("stdout", "[mock-agent] Turn completed cleanly.");
                listener.onTurnCompleted("end_turn", Map.of("totalTokens", 96));
            } catch (final Exception ex) {
                if (ex instanceof InterruptedException) {
                    Thread.currentThread().interrupt();
                }
                if (!state.cancelled.get()) {
                    log.debug("Mock agent turn interrupted for session {}: {}", state.sessionId, ex.getMessage());
                }
            }
        });
    }

    private void sleepBriefly(final long millis) throws InterruptedException {
        Thread.sleep(millis);
    }

    private String truncate(final String value, final int maxLen) {
        if (value == null) {
            return "";
        }
        return value.length() <= maxLen ? value : value.substring(0, maxLen) + "...";
    }

    private static final class MockSessionState {
        private final String sessionId;
        private final String externalSessionId;
        private final AgentEventListener listener;
        private final AtomicBoolean cancelled = new AtomicBoolean(false);
        private final ConcurrentHashMap<String, CompletableFuture<PermissionResponse>> pendingPermissions =
                new ConcurrentHashMap<>();

        private MockSessionState(
                final String sessionId,
                final String externalSessionId,
                final AgentEventListener listener
        ) {
            this.sessionId = sessionId;
            this.externalSessionId = externalSessionId;
            this.listener = listener;
        }
    }
}
