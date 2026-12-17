package com.agentworkspace.event.realtime;

import com.agentworkspace.event.domain.EventEnvelope;
import java.io.IOException;
import java.net.URI;
import java.util.Set;
import java.util.concurrent.ConcurrentHashMap;
import lombok.RequiredArgsConstructor;
import lombok.extern.slf4j.Slf4j;
import org.springframework.stereotype.Component;
import org.springframework.web.socket.CloseStatus;
import org.springframework.web.socket.TextMessage;
import org.springframework.web.socket.WebSocketSession;
import org.springframework.web.socket.handler.ConcurrentWebSocketSessionDecorator;
import org.springframework.web.socket.handler.TextWebSocketHandler;
import tools.jackson.core.JacksonException;
import tools.jackson.databind.JsonNode;
import tools.jackson.databind.ObjectMapper;

@Slf4j
@Component
@RequiredArgsConstructor
public class RealtimeGateway extends TextWebSocketHandler {

    private static final String WORKSPACE_PREFIX = "/ws/workspaces/";
    private static final String SESSION_PREFIX = "/ws/sessions/";
    private static final int SEND_TIME_LIMIT_MS = 5_000;
    private static final int BUFFER_SIZE_LIMIT_BYTES = 512 * 1024;
    private static final TextMessage PONG_MESSAGE = new TextMessage("{\"type\":\"pong\"}");

    private final ObjectMapper objectMapper;

    private final ConcurrentHashMap<String, Set<WebSocketSession>> workspaceSubscribers = new ConcurrentHashMap<>();
    private final ConcurrentHashMap<String, Set<WebSocketSession>> sessionSubscribers = new ConcurrentHashMap<>();
    private final ConcurrentHashMap<String, SessionRegistration> activeSessions = new ConcurrentHashMap<>();

    @Override
    public void afterConnectionEstablished(final WebSocketSession session) throws Exception {
        final ChannelTarget target = parseChannelTarget(session.getUri());
        if (target == null) {
            log.warn("Rejecting WebSocket connection with unrecognized path: {}", session.getUri());
            session.close(CloseStatus.BAD_DATA);
            return;
        }

        final WebSocketSession safeSession = new ConcurrentWebSocketSessionDecorator(
                session,
                SEND_TIME_LIMIT_MS,
                BUFFER_SIZE_LIMIT_BYTES
        );

        final ConcurrentHashMap<String, Set<WebSocketSession>> registry = registryFor(target.type());
        registry.computeIfAbsent(target.channelId(), ignored -> ConcurrentHashMap.newKeySet()).add(safeSession);
        activeSessions.put(session.getId(), new SessionRegistration(target.type(), target.channelId(), safeSession));
        log.debug("WebSocket subscribed: sessionId={}, channel={}:{}",
                session.getId(), target.type(), target.channelId());
    }

    @Override
    protected void handleTextMessage(final WebSocketSession session, final TextMessage message) {
        final String payload = message.getPayload();
        if (payload == null || payload.isBlank()) {
            return;
        }
        try {
            final JsonNode node = objectMapper.readTree(payload);
            if ("ping".equals(node.path("type").asString(""))) {
                final SessionRegistration registration = activeSessions.get(session.getId());
                final WebSocketSession target = registration != null ? registration.session() : session;
                if (target.isOpen()) {
                    target.sendMessage(PONG_MESSAGE);
                }
            }
        } catch (final JacksonException ex) {
            log.debug("Ignoring non-JSON WebSocket frame from session {}: {}", session.getId(), ex.getMessage());
        } catch (final IOException | RuntimeException ex) {
            log.warn("Failed sending pong to WebSocket session {}", session.getId(), ex);
            unregister(session.getId());
        }
    }

    @Override
    public void afterConnectionClosed(final WebSocketSession session, final CloseStatus status) {
        unregister(session.getId());
    }

    @Override
    public void handleTransportError(final WebSocketSession session, final Throwable exception) {
        log.warn("WebSocket transport error for session {}", session.getId(), exception);
        unregister(session.getId());
    }

    public void broadcastToSession(final String sessionId, final EventEnvelope envelope) {
        if (sessionId == null || sessionId.isBlank() || envelope == null) {
            return;
        }
        broadcast(sessionSubscribers, sessionId, envelope);
    }

    public void broadcastToWorkspace(final String workspaceId, final EventEnvelope envelope) {
        if (workspaceId == null || workspaceId.isBlank() || envelope == null) {
            return;
        }
        broadcast(workspaceSubscribers, workspaceId, envelope);
    }

    public int getSessionSubscriberCount(final String sessionId) {
        final Set<WebSocketSession> sessions = sessionSubscribers.get(sessionId);
        return sessions != null ? sessions.size() : 0;
    }

    public int getWorkspaceSubscriberCount(final String workspaceId) {
        final Set<WebSocketSession> sessions = workspaceSubscribers.get(workspaceId);
        return sessions != null ? sessions.size() : 0;
    }

    private void broadcast(
            final ConcurrentHashMap<String, Set<WebSocketSession>> registry,
            final String channelId,
            final EventEnvelope envelope
    ) {
        final Set<WebSocketSession> subscribers = registry.get(channelId);
        if (subscribers == null || subscribers.isEmpty()) {
            return;
        }

        final TextMessage textMessage;
        try {
            textMessage = new TextMessage(objectMapper.writeValueAsString(envelope));
        } catch (final JacksonException ex) {
            log.error("Failed to serialize EventEnvelope {} for channel {}", envelope.eventId(), channelId, ex);
            return;
        }

        for (final WebSocketSession subscriber : subscribers) {
            if (!subscriber.isOpen()) {
                unregister(subscriber.getId());
                continue;
            }
            try {
                subscriber.sendMessage(textMessage);
            } catch (final IOException | RuntimeException ex) {
                log.warn("Failed broadcasting event {} to WebSocket session {}",
                        envelope.eventId(), subscriber.getId(), ex);
                unregister(subscriber.getId());
            }
        }
    }

    private void unregister(final String wsSessionId) {
        final SessionRegistration registration = activeSessions.remove(wsSessionId);
        if (registration == null) {
            return;
        }
        final ConcurrentHashMap<String, Set<WebSocketSession>> registry = registryFor(registration.channelType());
        registry.computeIfPresent(registration.channelId(), (key, sessions) -> {
            sessions.remove(registration.session());
            return sessions.isEmpty() ? null : sessions;
        });
    }

    private ConcurrentHashMap<String, Set<WebSocketSession>> registryFor(final ChannelType type) {
        return type == ChannelType.WORKSPACE ? workspaceSubscribers : sessionSubscribers;
    }

    private ChannelTarget parseChannelTarget(final URI uri) {
        if (uri == null || uri.getPath() == null) {
            return null;
        }
        String path = uri.getPath();
        while (path.endsWith("/") && path.length() > 1) {
            path = path.substring(0, path.length() - 1);
        }
        if (path.startsWith(WORKSPACE_PREFIX)) {
            final String workspaceId = path.substring(WORKSPACE_PREFIX.length());
            if (!workspaceId.isBlank() && !workspaceId.contains("/")) {
                return new ChannelTarget(ChannelType.WORKSPACE, workspaceId);
            }
        } else if (path.startsWith(SESSION_PREFIX)) {
            final String sessionId = path.substring(SESSION_PREFIX.length());
            if (!sessionId.isBlank() && !sessionId.contains("/")) {
                return new ChannelTarget(ChannelType.SESSION, sessionId);
            }
        }
        return null;
    }

    private enum ChannelType {
        WORKSPACE,
        SESSION
    }

    private record ChannelTarget(ChannelType type, String channelId) {
    }

    private record SessionRegistration(ChannelType channelType, String channelId, WebSocketSession session) {
    }
}
