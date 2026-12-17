package com.agentworkspace.agent.domain;

import java.util.Collections;
import java.util.LinkedHashMap;
import java.util.Map;

public record AgentSessionConfig(
        String sessionId,
        String taskId,
        String taskKey,
        String taskTitle,
        String taskDescription,
        String workspacePath,
        String branchName,
        String initialPrompt,
        Map<String, String> environment
) {
    public AgentSessionConfig {
        environment = environment != null
                ? Collections.unmodifiableMap(new LinkedHashMap<>(environment))
                : Map.of();
    }
}
