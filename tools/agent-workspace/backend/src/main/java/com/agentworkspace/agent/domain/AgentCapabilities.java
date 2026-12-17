package com.agentworkspace.agent.domain;

public record AgentCapabilities(
        boolean supportsResume,
        boolean supportsFork,
        boolean supportsCancel,
        boolean supportsStreaming,
        boolean supportsPermissions
) {
    public static AgentCapabilities none() {
        return new AgentCapabilities(false, false, false, false, false);
    }
}
