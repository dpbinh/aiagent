package com.agentworkspace.session.api;

import com.agentworkspace.session.domain.AgentMessageDocument;
import com.agentworkspace.session.domain.DeliveryStatus;
import com.agentworkspace.session.domain.MessageRole;
import java.time.Instant;

public record MessageResponse(
        String id,
        String sessionId,
        String externalMessageId,
        MessageRole role,
        String content,
        DeliveryStatus deliveryStatus,
        Instant createdAt
) {
    public static MessageResponse from(final AgentMessageDocument doc) {
        return new MessageResponse(
                doc.getId(),
                doc.getSessionId(),
                doc.getExternalMessageId(),
                doc.getRole(),
                doc.getContent(),
                doc.getDeliveryStatus(),
                doc.getCreatedAt()
        );
    }
}
