package com.agentworkspace.event;

import static org.assertj.core.api.Assertions.assertThat;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.eq;
import static org.mockito.Mockito.never;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;

import com.agentworkspace.common.counter.SequenceCounterService;
import com.agentworkspace.event.application.EventService;
import com.agentworkspace.event.domain.AgentEventDocument;
import com.agentworkspace.event.domain.EventEnvelope;
import com.agentworkspace.event.domain.EventType;
import com.agentworkspace.event.infrastructure.AgentEventMongoRepository;
import com.agentworkspace.event.realtime.RealtimeGateway;
import java.time.Instant;
import java.util.List;
import java.util.Map;
import java.util.concurrent.atomic.AtomicLong;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.extension.ExtendWith;
import org.mockito.ArgumentCaptor;
import org.mockito.Mock;
import org.mockito.junit.jupiter.MockitoExtension;
import org.springframework.data.domain.PageRequest;
import org.springframework.data.domain.Pageable;

@ExtendWith(MockitoExtension.class)
class EventServiceTest {

    @Mock
    private AgentEventMongoRepository eventRepository;

    @Mock
    private SequenceCounterService sequenceCounterService;

    @Mock
    private RealtimeGateway realtimeGateway;

    private EventService eventService;

    @BeforeEach
    void setUp() {
        eventService = new EventService(eventRepository, sequenceCounterService, realtimeGateway);
    }

    @Test
    void recordAndPublishAssignsMonotonicSequenceAndBroadcastsWorkspaceEvents() {
        final AtomicLong seq = new AtomicLong(0);
        when(sequenceCounterService.nextEventSequence("sess-1"))
                .thenAnswer(invocation -> seq.incrementAndGet());
        when(eventRepository.save(any(AgentEventDocument.class))).thenAnswer(invocation -> {
            final AgentEventDocument doc = invocation.getArgument(0);
            doc.setId("evt-" + doc.getSequence());
            return doc;
        });

        final EventEnvelope first = eventService.recordAndPublish(
                "default",
                "task-1",
                "sess-1",
                EventType.SESSION_STARTED,
                Map.of("branch", "agent/task-101-sess"),
                Map.of("raw", true)
        );
        final EventEnvelope second = eventService.recordAndPublish(
                "default",
                "task-1",
                "sess-1",
                EventType.AGENT_MESSAGE,
                Map.of("text", "Working on it"),
                null
        );

        assertThat(first.eventId()).isEqualTo("evt-1");
        assertThat(first.sequence()).isEqualTo(1L);
        assertThat(first.eventType()).isEqualTo(EventType.SESSION_STARTED);

        assertThat(second.eventId()).isEqualTo("evt-2");
        assertThat(second.sequence()).isEqualTo(2L);
        assertThat(second.eventType()).isEqualTo(EventType.AGENT_MESSAGE);

        verify(realtimeGateway).broadcastToSession("sess-1", first);
        verify(realtimeGateway).broadcastToWorkspace("default", first);

        verify(realtimeGateway).broadcastToSession("sess-1", second);
        verify(realtimeGateway, never()).broadcastToWorkspace("default", second);
    }

    @Test
    void findEventsAfterReturnsOrderedEnvelopesAndClampsLimit() {
        final AgentEventDocument doc2 = buildDocument("evt-2", "sess-1", "task-1", EventType.TOOL_ACTIVITY, 2L);
        final AgentEventDocument doc3 = buildDocument("evt-3", "sess-1", "task-1", EventType.AGENT_MESSAGE, 3L);

        when(eventRepository.findBySessionIdAndSequenceGreaterThanOrderBySequenceAsc(
                eq("sess-1"),
                eq(1L),
                any(Pageable.class)
        )).thenReturn(List.of(doc2, doc3));

        final List<EventEnvelope> result = eventService.findEventsAfter("sess-1", 1L, 5000);

        assertThat(result).hasSize(2);
        assertThat(result.get(0).sequence()).isEqualTo(2L);
        assertThat(result.get(1).sequence()).isEqualTo(3L);

        final ArgumentCaptor<Pageable> pageableCaptor = ArgumentCaptor.forClass(Pageable.class);
        verify(eventRepository).findBySessionIdAndSequenceGreaterThanOrderBySequenceAsc(
                eq("sess-1"),
                eq(1L),
                pageableCaptor.capture()
        );
        assertThat(pageableCaptor.getValue()).isEqualTo(PageRequest.of(0, EventService.MAX_EVENT_LIMIT));
    }

    private AgentEventDocument buildDocument(
            final String id,
            final String sessionId,
            final String taskId,
            final EventType type,
            final long sequence
    ) {
        final AgentEventDocument doc = new AgentEventDocument();
        doc.setId(id);
        doc.setSessionId(sessionId);
        doc.setTaskId(taskId);
        doc.setEventType(type);
        doc.setSequence(sequence);
        doc.setPayload(Map.of("seq", sequence));
        doc.setOccurredAt(Instant.now());
        doc.setReceivedAt(Instant.now());
        return doc;
    }
}
