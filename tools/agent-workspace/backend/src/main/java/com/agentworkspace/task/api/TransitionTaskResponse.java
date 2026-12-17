package com.agentworkspace.task.api;

public record TransitionTaskResponse(
        TaskResponse task,
        String sessionId,
        boolean idempotentReplay
) {
}
