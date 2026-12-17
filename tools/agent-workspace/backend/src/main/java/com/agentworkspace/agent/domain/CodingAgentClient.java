package com.agentworkspace.agent.domain;

/**
 * Agent-agnostic internal contract for coding agent adapters (Spec §6.2).
 * Business services must never depend on ACP JSON-RPC method names directly.
 */
public interface CodingAgentClient {

    String providerName();

    AgentCapabilities getCapabilities();

    AgentSessionHandle startSession(AgentSessionConfig config, AgentEventListener listener);

    void sendMessage(AgentSessionHandle session, String message);

    void cancel(AgentSessionHandle session);

    AgentSessionHandle resumeSession(
            AgentSessionConfig config,
            String externalSessionId,
            AgentEventListener listener
    );

    void respondToPermission(AgentSessionHandle session, PermissionResponse response);

    void close(AgentSessionHandle session);
}
