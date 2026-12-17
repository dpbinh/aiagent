package com.agentworkspace.task.api;

import java.time.Instant;

public record ActiveSessionSummary(
        String sessionId,
        String status,
        String provider,
        Instant lastActivityAt,
        boolean needsAttention
) {
}
