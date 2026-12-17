package com.agentworkspace.task.api;

import com.agentworkspace.task.domain.SessionAction;
import com.agentworkspace.task.domain.TaskStatus;
import jakarta.validation.constraints.Min;
import jakarta.validation.constraints.NotNull;
import jakarta.validation.constraints.Size;

public record TransitionTaskRequest(
        @NotNull(message = "targetStatus is required")
        TaskStatus targetStatus,

        @Min(value = 0, message = "Order must be non-negative")
        Integer order,

        SessionAction sessionAction,

        @Size(max = 128, message = "idempotencyKey must not exceed 128 characters")
        String idempotencyKey,

        Boolean startSession
) {
    public TransitionTaskRequest(
            final TaskStatus targetStatus,
            final Integer order,
            final SessionAction sessionAction,
            final String idempotencyKey
    ) {
        this(targetStatus, order, sessionAction, idempotencyKey, null);
    }
}
