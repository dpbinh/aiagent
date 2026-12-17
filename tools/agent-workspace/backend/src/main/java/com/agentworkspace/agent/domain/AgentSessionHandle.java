package com.agentworkspace.agent.domain;

import java.util.Collections;
import java.util.LinkedHashMap;
import java.util.Map;

public record AgentSessionHandle(
        String sessionId,
        String provider,
        String externalSessionId,
        Long processId,
        AgentCapabilities capabilities,
        Map<String, Object> metadata
) {
    public AgentSessionHandle {
        capabilities = capabilities != null ? capabilities : AgentCapabilities.none();
        metadata = metadata != null
                ? Collections.unmodifiableMap(new LinkedHashMap<>(metadata))
                : Map.of();
    }
}
