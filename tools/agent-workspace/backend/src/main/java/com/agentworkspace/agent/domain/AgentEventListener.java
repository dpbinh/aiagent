package com.agentworkspace.agent.domain;

import com.agentworkspace.event.domain.EventType;
import java.util.Map;

public interface AgentEventListener {

    void onEvent(EventType eventType, Map<String, Object> payload, Object rawPayload);

    void onPermissionRequest(PermissionRequest request);

    void onTerminalOutput(String stream, String line);

    void onProcessExit(Integer exitCode, String signal);

    void onError(String errorCode, String message, Throwable cause);

    default void onTurnCompleted(final String stopReason, final Map<String, Object> usage) {
        // Optional hook for turn completion notifications
    }
}
