package com.agentworkspace.agent.domain;

public record PermissionResponse(
        String requestId,
        String decision,
        String optionId,
        String note
) {
    public boolean isAllowed() {
        return decision != null
                && ("ALLOW".equalsIgnoreCase(decision)
                || "APPROVE".equalsIgnoreCase(decision)
                || "APPROVED".equalsIgnoreCase(decision));
    }
}
