package com.agentworkspace.event.domain;

import java.time.Instant;
import java.util.Collections;
import java.util.LinkedHashMap;
import java.util.Map;

public record EventEnvelope(
        String eventId,
        String taskId,
        String sessionId,
        EventType eventType,
        Instant occurredAt,
        long sequence,
        Map<String, Object> payload
) {
    public EventEnvelope {
        payload = payload != null
                ? Collections.unmodifiableMap(new LinkedHashMap<>(payload))
                : Map.of();
    }
}
