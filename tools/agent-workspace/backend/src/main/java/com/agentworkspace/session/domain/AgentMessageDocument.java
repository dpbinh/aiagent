package com.agentworkspace.session.domain;

import java.time.Instant;
import lombok.Getter;
import lombok.NoArgsConstructor;
import lombok.Setter;
import org.springframework.data.annotation.Id;
import org.springframework.data.mongodb.core.index.CompoundIndex;
import org.springframework.data.mongodb.core.mapping.Document;

@Document(collection = "agent_messages")
@CompoundIndex(name = "idx_message_session_created", def = "{'sessionId': 1, 'createdAt': 1}")
@Getter
@Setter
@NoArgsConstructor
public class AgentMessageDocument {

    @Id
    private String id;

    private String sessionId;

    private String externalMessageId;

    private MessageRole role;

    private String content;

    private DeliveryStatus deliveryStatus = DeliveryStatus.SENT;

    private Instant createdAt;
}
