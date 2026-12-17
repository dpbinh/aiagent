package com.agentworkspace.task.domain;

import java.time.Instant;
import lombok.Getter;
import lombok.NoArgsConstructor;
import lombok.Setter;
import org.springframework.data.annotation.Id;
import org.springframework.data.mongodb.core.index.Indexed;
import org.springframework.data.mongodb.core.mapping.Document;

@Document(collection = "idempotency_keys")
@Getter
@Setter
@NoArgsConstructor
public class IdempotencyKeyDocument {

    @Id
    private String id;

    private String taskId;

    private TaskStatus targetStatus;

    private String responseSessionId;

    @Indexed(expireAfter = "24h")
    private Instant createdAt;

    public IdempotencyKeyDocument(
            final String id,
            final String taskId,
            final TaskStatus targetStatus,
            final String responseSessionId,
            final Instant createdAt
    ) {
        this.id = id;
        this.taskId = taskId;
        this.targetStatus = targetStatus;
        this.responseSessionId = responseSessionId;
        this.createdAt = createdAt;
    }
}
