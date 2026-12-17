package com.agentworkspace.common.exception;

import java.time.Instant;
import java.util.Map;

public record ApiErrorResponse(
        String code,
        String message,
        String correlationId,
        Instant timestamp,
        Map<String, String> details
) {
    public ApiErrorResponse(final String code, final String message, final String correlationId, final Instant timestamp) {
        this(code, message, correlationId, timestamp, Map.of());
    }
}
