package com.agentworkspace.session.api;

public record CreateSessionRequest(
        String provider,
        String initialPrompt
) {
}
