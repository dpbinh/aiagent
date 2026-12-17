package com.agentworkspace.session.domain;

public enum SessionStatus {
    CREATED,
    STARTING,
    RUNNING,
    WAITING_FOR_INPUT,
    COMPLETED,
    FAILED,
    STOPPING,
    STOPPED,
    DISCONNECTED
}
