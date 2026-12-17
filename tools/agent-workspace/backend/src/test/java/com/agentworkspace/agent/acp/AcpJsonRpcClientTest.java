package com.agentworkspace.agent.acp;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

import com.agentworkspace.agent.domain.AgentCapabilities;
import com.agentworkspace.agent.domain.AgentEventListener;
import com.agentworkspace.agent.domain.PermissionRequest;
import com.agentworkspace.common.config.AppProperties;
import com.agentworkspace.event.domain.EventType;
import java.time.Duration;
import java.util.ArrayList;
import java.util.List;
import java.util.Map;
import java.util.concurrent.CompletableFuture;
import java.util.concurrent.CopyOnWriteArrayList;
import java.util.concurrent.ExecutionException;
import java.util.concurrent.TimeUnit;
import java.util.concurrent.TimeoutException;
import java.util.concurrent.atomic.AtomicReference;
import org.junit.jupiter.api.Test;
import tools.jackson.databind.JsonNode;
import tools.jackson.databind.ObjectMapper;

class AcpJsonRpcClientTest {

    private final ObjectMapper objectMapper = new ObjectMapper();

    @Test
    void shouldCorrelateOutOfOrderRequestsAndResponses() throws Exception {
        final List<String> sent = new CopyOnWriteArrayList<>();
        final AcpJsonRpcClient client = new AcpJsonRpcClient(objectMapper, sent::add, null, null);

        final CompletableFuture<JsonNode> first = client.sendRequest("initialize", Map.of("protocolVersion", 1));
        final CompletableFuture<JsonNode> second = client.sendRequest("session/new", Map.of("cwd", "/workspaces/wt-1"));

        assertThat(sent).hasSize(2);
        assertThat(client.pendingRequestCount()).isEqualTo(2);

        // Respond out of order: id=2 first, then id=1
        client.handleIncomingLine("""
                {"jsonrpc":"2.0","id":2,"result":{"sessionId":"ext-uuid-2"}}
                """);
        client.handleIncomingLine("""
                {"jsonrpc":"2.0","id":1,"result":{"protocolVersion":1}}
                """);

        assertThat(second.get(2, TimeUnit.SECONDS).path("sessionId").asString()).isEqualTo("ext-uuid-2");
        assertThat(first.get(2, TimeUnit.SECONDS).path("protocolVersion").asInt()).isEqualTo(1);
        assertThat(client.pendingRequestCount()).isZero();
    }

    @Test
    void shouldFailFutureOnJsonRpcErrorResponse() {
        final List<String> sent = new ArrayList<>();
        final AcpJsonRpcClient client = new AcpJsonRpcClient(objectMapper, sent::add, null, null);

        final CompletableFuture<JsonNode> future = client.sendRequest("session/load", Map.of("sessionId", "missing"));
        client.handleIncomingLine("""
                {"jsonrpc":"2.0","id":1,"error":{"code":-32602,"message":"Session not found"}}
                """);

        assertThatThrownBy(() -> future.get(2, TimeUnit.SECONDS))
                .isInstanceOf(ExecutionException.class)
                .hasCauseInstanceOf(AcpJsonRpcClient.AcpRpcException.class)
                .hasMessageContaining("Session not found");
        assertThat(client.pendingRequestCount()).isZero();
    }

    @Test
    void shouldTimeoutAndCleanupPendingRequests() throws Exception {
        final AcpJsonRpcClient client = new AcpJsonRpcClient(objectMapper, line -> {}, null, null);

        final CompletableFuture<JsonNode> future =
                client.sendRequest("initialize", Map.of(), Duration.ofMillis(60));

        assertThatThrownBy(() -> future.get(2, TimeUnit.SECONDS))
                .isInstanceOf(ExecutionException.class)
                .hasCauseInstanceOf(TimeoutException.class);

        // Allow whenComplete cleanup to run
        Thread.sleep(20);
        assertThat(client.pendingRequestCount()).isZero();
    }

    @Test
    void shouldHandleInboundPermissionRequestAndSendResponse() throws Exception {
        final List<String> sent = new CopyOnWriteArrayList<>();
        final AtomicReference<String> capturedReqId = new AtomicReference<>();
        final AtomicReference<String> capturedMethod = new AtomicReference<>();

        final AcpJsonRpcClient client = new AcpJsonRpcClient(
                objectMapper,
                sent::add,
                null,
                (requestId, method, params) -> {
                    capturedReqId.set(requestId);
                    capturedMethod.set(method);
                }
        );

        client.handleIncomingLine("""
                {"jsonrpc":"2.0","id":42,"method":"session/request_permission","params":{"toolCall":{"title":"Run tests","kind":"shell"},"options":[{"optionId":"allow-once","name":"Allow once","kind":"allow_once"}]}}
                """);

        assertThat(capturedReqId.get()).isEqualTo("42");
        assertThat(capturedMethod.get()).isEqualTo("session/request_permission");
        assertThat(client.hasPendingServerRequest("42")).isTrue();

        client.sendServerResponse("42", Map.of("outcome", Map.of("outcome", "selected", "optionId", "allow-once")));

        assertThat(client.hasPendingServerRequest("42")).isFalse();
        assertThat(sent).hasSize(1);
        final JsonNode responseNode = objectMapper.readTree(sent.getFirst());
        assertThat(responseNode.get("id").asInt()).isEqualTo(42);
        assertThat(responseNode.path("result").path("outcome").path("optionId").asString()).isEqualTo("allow-once");
    }

    @Test
    void shouldFailAllPendingOnProcessExit() {
        final AcpJsonRpcClient client = new AcpJsonRpcClient(objectMapper, line -> {}, null, null);
        final CompletableFuture<JsonNode> f1 = client.sendRequest("session/prompt", Map.of());
        final CompletableFuture<JsonNode> f2 = client.sendRequest("session/new", Map.of());

        client.failAllPending(new IllegalStateException("Process exited with code 137"));

        assertThat(f1).isCompletedExceptionally();
        assertThat(f2).isCompletedExceptionally();
        assertThat(client.pendingRequestCount()).isZero();
    }

    @Test
    void shouldParseAntigravitySpikeCapabilitiesAndNormalizeUpdates() throws Exception {
        final SandboxWsTransport transport = new SandboxWsTransport(
                new AppProperties(null, null, null, null),
                objectMapper
        );
        final AntigravityAcpAdapter adapter = new AntigravityAcpAdapter(transport, objectMapper);

        final JsonNode initResult = objectMapper.readTree("""
                {
                  "protocolVersion": 1,
                  "agentInfo": {"name": "Antigravity ACP Server", "version": "1.5.32"},
                  "agentCapabilities": {
                    "loadSession": true,
                    "sessionCapabilities": {"resume": {}, "fork": {}, "load": {}}
                  }
                }
                """);

        final AgentCapabilities caps = adapter.parseCapabilities(initResult);
        assertThat(caps.supportsResume()).isTrue();
        assertThat(caps.supportsFork()).isTrue();
        assertThat(caps.supportsCancel()).isTrue();
        assertThat(caps.supportsStreaming()).isTrue();
        assertThat(caps.supportsPermissions()).isTrue();

        final List<EventType> observedTypes = new ArrayList<>();
        final AtomicReference<PermissionRequest> observedPerm = new AtomicReference<>();
        final AgentEventListener listener = new AgentEventListener() {
            @Override
            public void onEvent(final EventType eventType, final Map<String, Object> payload, final Object rawPayload) {
                observedTypes.add(eventType);
            }

            @Override
            public void onPermissionRequest(final PermissionRequest request) {
                observedPerm.set(request);
            }

            @Override
            public void onTerminalOutput(final String stream, final String line) {
            }

            @Override
            public void onProcessExit(final Integer exitCode, final String signal) {
            }

            @Override
            public void onError(final String errorCode, final String message, final Throwable cause) {
            }
        };

        adapter.handleNotification("session/update", objectMapper.readTree("""
                {"sessionId":"ext-1","update":{"sessionUpdate":"agent_message_chunk","content":{"type":"text","text":"Hello"},"messageId":"step-1"}}
                """), listener);
        adapter.handleNotification("session/update", objectMapper.readTree("""
                {"sessionId":"ext-1","update":{"sessionUpdate":"usage_update","used":100,"size":1000}}
                """), listener);
        adapter.handleNotification("session/update", objectMapper.readTree("""
                {"sessionId":"ext-1","update":{"sessionUpdate":"future_unknown_kind","foo":"bar"}}
                """), listener);

        assertThat(observedTypes).containsExactly(
                EventType.AGENT_MESSAGE,
                EventType.AGENT_THOUGHT_OR_PROGRESS,
                EventType.AGENT_THOUGHT_OR_PROGRESS
        );

        adapter.handleServerRequest("99", "session/request_permission", objectMapper.readTree("""
                {"toolCall":{"title":"Edit file","kind":"fs"},"options":[{"optionId":"allow-1","name":"Allow","kind":"allow_once"}]}
                """), listener);
        assertThat(observedPerm.get()).isNotNull();
        assertThat(observedPerm.get().requestId()).isEqualTo("99");
        assertThat(observedPerm.get().options()).hasSize(1);
    }

    @Test
    void shouldRemovePendingServerRequestAndSendJsonRpcErrorOnSendServerError() throws Exception {
        final List<String> sent = new CopyOnWriteArrayList<>();
        final AtomicReference<String> capturedReqId = new AtomicReference<>();

        final AcpJsonRpcClient client = new AcpJsonRpcClient(
                objectMapper,
                sent::add,
                null,
                (requestId, method, params) -> capturedReqId.set(requestId)
        );

        client.handleIncomingLine("""
                {"jsonrpc":"2.0","id":"req-77","method":"fs/read_text_file","params":{"path":"/tmp/a.txt"}}
                """);

        assertThat(capturedReqId.get()).isEqualTo("req-77");
        assertThat(client.hasPendingServerRequest("req-77")).isTrue();

        client.sendServerError("req-77", -32601, "Unsupported method: fs/read_text_file");

        assertThat(client.hasPendingServerRequest("req-77")).isFalse();
        assertThat(sent).hasSize(1);
        final JsonNode errorFrame = objectMapper.readTree(sent.getFirst());
        assertThat(errorFrame.path("jsonrpc").asString()).isEqualTo("2.0");
        assertThat(errorFrame.path("id").asString()).isEqualTo("req-77");
        assertThat(errorFrame.path("error").path("code").asInt()).isEqualTo(-32601);
        assertThat(errorFrame.path("error").path("message").asString())
                .isEqualTo("Unsupported method: fs/read_text_file");
    }

    @Test
    void shouldReplyWithMethodNotFoundErrorForUnhandledServerRequestInAdapter() throws Exception {
        final List<String> sent = new CopyOnWriteArrayList<>();
        final SandboxWsTransport transport = new SandboxWsTransport(
                new AppProperties(null, null, null, null),
                objectMapper
        );
        final AntigravityAcpAdapter adapter = new AntigravityAcpAdapter(transport, objectMapper);
        final AtomicReference<AcpJsonRpcClient> rpcRef = new AtomicReference<>();
        final AgentEventListener noopListener = new AgentEventListener() {
            @Override
            public void onEvent(final EventType eventType, final Map<String, Object> payload, final Object rawPayload) {
            }

            @Override
            public void onPermissionRequest(final PermissionRequest request) {
            }

            @Override
            public void onTerminalOutput(final String stream, final String line) {
            }

            @Override
            public void onProcessExit(final Integer exitCode, final String signal) {
            }

            @Override
            public void onError(final String errorCode, final String message, final Throwable cause) {
            }
        };

        final AcpJsonRpcClient client = new AcpJsonRpcClient(
                objectMapper,
                sent::add,
                null,
                (requestId, method, params) ->
                        adapter.handleServerRequest(requestId, method, params, noopListener, rpcRef.get())
        );
        rpcRef.set(client);

        client.handleIncomingLine("""
                {"jsonrpc":"2.0","id":105,"method":"terminal/create","params":{}}
                """);

        assertThat(client.hasPendingServerRequest("105")).isFalse();
        assertThat(sent).hasSize(1);
        final JsonNode errorFrame = objectMapper.readTree(sent.getFirst());
        assertThat(errorFrame.path("jsonrpc").asString()).isEqualTo("2.0");
        assertThat(errorFrame.path("id").asInt()).isEqualTo(105);
        assertThat(errorFrame.path("error").path("code").asInt()).isEqualTo(-32601);
        assertThat(errorFrame.path("error").path("message").asString())
                .isEqualTo("Unsupported method: terminal/create");
    }
}
