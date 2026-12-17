package com.agentworkspace.event.application;

import com.agentworkspace.common.counter.SequenceCounterService;
import com.agentworkspace.event.domain.AgentEventDocument;
import com.agentworkspace.event.domain.EventEnvelope;
import com.agentworkspace.event.domain.EventType;
import com.agentworkspace.event.infrastructure.AgentEventMongoRepository;
import com.agentworkspace.event.realtime.RealtimeGateway;
import java.time.Instant;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import lombok.RequiredArgsConstructor;
import org.springframework.data.domain.PageRequest;
import org.springframework.stereotype.Service;

@Service
@RequiredArgsConstructor
public class EventService {

    public static final int DEFAULT_EVENT_LIMIT = 200;
    public static final int MAX_EVENT_LIMIT = 1000;

    private final AgentEventMongoRepository eventRepository;
    private final SequenceCounterService sequenceCounterService;
    private final RealtimeGateway realtimeGateway;

    public EventEnvelope recordAndPublish(
            final String workspaceId,
            final String taskId,
            final String sessionId,
            final EventType type,
            final Map<String, Object> payload,
            final Object rawPayload
    ) {
        return recordAndPublish(workspaceId, taskId, sessionId, type, payload, rawPayload, Instant.now());
    }

    public EventEnvelope recordAndPublish(
            final String workspaceId,
            final String taskId,
            final String sessionId,
            final EventType type,
            final Map<String, Object> payload,
            final Object rawPayload,
            final Instant occurredAt
    ) {
        if (sessionId == null || sessionId.isBlank()) {
            throw new IllegalArgumentException("sessionId must not be blank");
        }
        if (type == null) {
            throw new IllegalArgumentException("eventType must not be null");
        }

        final long sequence = sequenceCounterService.nextEventSequence(sessionId);
        final Instant now = Instant.now();
        final Instant effectiveOccurredAt = occurredAt != null ? occurredAt : now;
        final Map<String, Object> safePayload = payload != null ? new LinkedHashMap<>(payload) : Map.of();

        final AgentEventDocument document = new AgentEventDocument();
        document.setSessionId(sessionId);
        document.setTaskId(taskId);
        document.setEventType(type);
        document.setSequence(sequence);
        document.setPayload(safePayload);
        document.setRawPayload(rawPayload);
        document.setOccurredAt(effectiveOccurredAt);
        document.setReceivedAt(now);

        final AgentEventDocument saved = eventRepository.save(document);
        final EventEnvelope envelope = toEnvelope(saved);

        realtimeGateway.broadcastToSession(sessionId, envelope);
        if (type.isWorkspaceLevel() && workspaceId != null && !workspaceId.isBlank()) {
            realtimeGateway.broadcastToWorkspace(workspaceId, envelope);
        }

        return envelope;
    }

    public List<EventEnvelope> findEventsAfter(
            final String sessionId,
            final long afterSequence,
            final int limit
    ) {
        if (sessionId == null || sessionId.isBlank()) {
            throw new IllegalArgumentException("sessionId must not be blank");
        }
        final int clampedLimit = clampLimit(limit);
        final List<AgentEventDocument> documents = eventRepository
                .findBySessionIdAndSequenceGreaterThanOrderBySequenceAsc(
                        sessionId,
                        afterSequence,
                        PageRequest.of(0, clampedLimit)
                );
        return documents.stream().map(this::toEnvelope).toList();
    }

    private EventEnvelope toEnvelope(final AgentEventDocument document) {
        return new EventEnvelope(
                document.getId(),
                document.getTaskId(),
                document.getSessionId(),
                document.getEventType(),
                document.getOccurredAt(),
                document.getSequence(),
                document.getPayload()
        );
    }

    private int clampLimit(final int limit) {
        if (limit <= 0) {
            return DEFAULT_EVENT_LIMIT;
        }
        return Math.min(limit, MAX_EVENT_LIMIT);
    }
}
