package com.agentworkspace.event.realtime;

import static org.assertj.core.api.Assertions.assertThat;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.Mockito.doThrow;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;

import com.agentworkspace.event.domain.EventEnvelope;
import com.agentworkspace.event.domain.EventType;
import java.io.IOException;
import java.net.URI;
import java.time.Instant;
import java.util.Map;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.mockito.ArgumentCaptor;
import org.springframework.web.socket.CloseStatus;
import org.springframework.web.socket.TextMessage;
import org.springframework.web.socket.WebSocketSession;
import tools.jackson.databind.JsonNode;
import tools.jackson.databind.ObjectMapper;
import tools.jackson.databind.json.JsonMapper;

class RealtimeGatewayTest {

    private ObjectMapper objectMapper;
    private RealtimeGateway gateway;

    @BeforeEach
    void setUp() {
        objectMapper = JsonMapper.builder().build();
        gateway = new RealtimeGateway(objectMapper);
    }

    @Test
    void broadcastsEnvelopeToSessionSubscriber() throws Exception {
        final WebSocketSession wsSession = mockSession("ws-1", "/ws/sessions/sess-1");
        gateway.afterConnectionEstablished(wsSession);

        assertThat(gateway.getSessionSubscriberCount("sess-1")).isEqualTo(1);

        final EventEnvelope envelope = new EventEnvelope(
                "evt-10",
                "task-1",
                "sess-1",
                EventType.AGENT_MESSAGE,
                Instant.parse("2026-12-16T10:00:00Z"),
                4L,
                Map.of("text", "Hello from agent")
        );

        gateway.broadcastToSession("sess-1", envelope);

        final ArgumentCaptor<TextMessage> messageCaptor = ArgumentCaptor.forClass(TextMessage.class);
        verify(wsSession).sendMessage(messageCaptor.capture());

        final JsonNode json = objectMapper.readTree(messageCaptor.getValue().getPayload());
        assertThat(json.path("eventId").asString()).isEqualTo("evt-10");
        assertThat(json.path("sequence").asLong()).isEqualTo(4L);
        assertThat(json.path("eventType").asString()).isEqualTo("AGENT_MESSAGE");
        assertThat(json.path("payload").path("text").asString()).isEqualTo("Hello from agent");

        gateway.afterConnectionClosed(wsSession, CloseStatus.NORMAL);
        assertThat(gateway.getSessionSubscriberCount("sess-1")).isZero();
    }

    @Test
    void broadcastsEnvelopeToWorkspaceSubscriberAndHandlesPingPong() throws Exception {
        final WebSocketSession wsSession = mockSession("ws-2", "/ws/workspaces/default");
        gateway.afterConnectionEstablished(wsSession);

        assertThat(gateway.getWorkspaceSubscriberCount("default")).isEqualTo(1);

        gateway.handleTextMessage(wsSession, new TextMessage("{\"type\":\"ping\"}"));
        final ArgumentCaptor<TextMessage> pongCaptor = ArgumentCaptor.forClass(TextMessage.class);
        verify(wsSession).sendMessage(pongCaptor.capture());
        assertThat(pongCaptor.getValue().getPayload()).isEqualTo("{\"type\":\"pong\"}");

        final EventEnvelope envelope = new EventEnvelope(
                "evt-11",
                "task-1",
                "sess-1",
                EventType.SESSION_STARTED,
                Instant.parse("2026-12-16T10:01:00Z"),
                1L,
                Map.of("status", "RUNNING")
        );
        gateway.broadcastToWorkspace("default", envelope);
        assertThat(gateway.getWorkspaceSubscriberCount("default")).isEqualTo(1);
    }

    @Test
    void rejectsInvalidWebSocketPath() throws Exception {
        final WebSocketSession wsSession = mockSession("ws-bad", "/ws/invalid/123");
        gateway.afterConnectionEstablished(wsSession);

        verify(wsSession).close(CloseStatus.BAD_DATA);
        assertThat(gateway.getSessionSubscriberCount("123")).isZero();
        assertThat(gateway.getWorkspaceSubscriberCount("123")).isZero();
    }

    @Test
    void isolatesDeadSubscriberFromHealthySubscribers() throws Exception {
        final WebSocketSession broken = mockSession("ws-broken", "/ws/sessions/sess-2");
        final WebSocketSession healthy = mockSession("ws-healthy", "/ws/sessions/sess-2");
        doThrow(new IOException("Broken pipe")).when(broken).sendMessage(any(TextMessage.class));

        gateway.afterConnectionEstablished(broken);
        gateway.afterConnectionEstablished(healthy);
        assertThat(gateway.getSessionSubscriberCount("sess-2")).isEqualTo(2);

        final EventEnvelope envelope = new EventEnvelope(
                "evt-12",
                "task-2",
                "sess-2",
                EventType.TOOL_ACTIVITY,
                Instant.now(),
                1L,
                Map.of("tool", "read_file")
        );
        gateway.broadcastToSession("sess-2", envelope);

        verify(healthy).sendMessage(any(TextMessage.class));
        assertThat(gateway.getSessionSubscriberCount("sess-2")).isEqualTo(1);
    }

    private WebSocketSession mockSession(final String id, final String path) {
        final WebSocketSession session = mock(WebSocketSession.class);
        when(session.getId()).thenReturn(id);
        when(session.getUri()).thenReturn(URI.create("ws://localhost:8080" + path));
        when(session.isOpen()).thenReturn(true);
        return session;
    }
}
