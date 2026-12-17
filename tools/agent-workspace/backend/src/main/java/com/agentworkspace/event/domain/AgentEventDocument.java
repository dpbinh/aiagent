package com.agentworkspace.event.domain;

import java.time.Instant;
import java.util.Map;
import lombok.Getter;
import lombok.NoArgsConstructor;
import lombok.Setter;
import org.springframework.data.annotation.Id;
import org.springframework.data.mongodb.core.index.CompoundIndex;
import org.springframework.data.mongodb.core.mapping.Document;

@Document(collection = "agent_events")
@CompoundIndex(name = "session_seq_idx", def = "{'sessionId': 1, 'sequence': 1}", unique = true)
@Getter
@Setter
@NoArgsConstructor
public class AgentEventDocument {

    @Id
    private String id;

    private String sessionId;

    private String taskId;

    private EventType eventType;

    private long sequence;

    private Map<String, Object> payload;

    private Object rawPayload;

    private Instant occurredAt;

    private Instant receivedAt;
}
