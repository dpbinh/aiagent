package com.agentworkspace.agent.acp;

public record SandboxProcessInfo(
        String sessionId,
        long pid,
        String cwd,
        String startedAt
) {
}
