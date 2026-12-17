package com.agentworkspace.event.domain;

public enum EventType {
    SESSION_STARTED(true),
    SESSION_STATUS_CHANGED(true),
    USER_MESSAGE(false),
    AGENT_MESSAGE(false),
    AGENT_THOUGHT_OR_PROGRESS(false),
    TOOL_ACTIVITY(false),
    PERMISSION_REQUESTED(true),
    PERMISSION_RESOLVED(true),
    FILE_CHANGED(false),
    COMMAND_OUTPUT(false),
    SESSION_COMPLETED(true),
    SESSION_FAILED(true),
    SESSION_DISCONNECTED(true);

    private final boolean workspaceLevel;

    EventType(final boolean workspaceLevel) {
        this.workspaceLevel = workspaceLevel;
    }

    public boolean isWorkspaceLevel() {
        return workspaceLevel;
    }
}
