package com.agentworkspace.agent.domain;

import java.util.Collections;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;

public record PermissionRequest(
        String requestId,
        String title,
        String description,
        String toolName,
        List<PermissionOption> options,
        Map<String, Object> rawParams
) {
    public PermissionRequest {
        options = options != null ? List.copyOf(options) : List.of();
        rawParams = rawParams != null
                ? Collections.unmodifiableMap(new LinkedHashMap<>(rawParams))
                : Map.of();
    }

    public record PermissionOption(
            String optionId,
            String label,
            String kind
    ) {
    }
}
