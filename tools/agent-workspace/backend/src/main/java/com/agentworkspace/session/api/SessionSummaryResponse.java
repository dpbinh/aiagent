package com.agentworkspace.session.api;

import com.agentworkspace.agent.domain.AgentCapabilities;
import com.agentworkspace.session.domain.AgentSessionDocument;
import com.agentworkspace.session.domain.SessionStatus;
import java.time.Instant;

public record SessionSummaryResponse(
        String id,
        String taskId,
        String taskKey,
        String provider,
        String externalSessionId,
        SessionStatus status,
        String workspacePath,
        String branchName,
        Long processId,
        AgentCapabilities capabilities,
        Instant startedAt,
        Instant endedAt,
        Instant lastActivityAt,
        String errorCode,
        String errorMessage
) {
    public static SessionSummaryResponse from(final AgentSessionDocument doc) {
        return new SessionSummaryResponse(
                doc.getId(),
                doc.getTaskId(),
                doc.getTaskKey(),
                doc.getProvider(),
                doc.getExternalSessionId(),
                doc.getStatus(),
                doc.getWorkspacePath(),
                doc.getBranchName(),
                doc.getProcessId(),
                doc.getCapabilities(),
                doc.getStartedAt(),
                doc.getEndedAt(),
                doc.getLastActivityAt(),
                doc.getErrorCode(),
                doc.getErrorMessage()
        );
    }
}
