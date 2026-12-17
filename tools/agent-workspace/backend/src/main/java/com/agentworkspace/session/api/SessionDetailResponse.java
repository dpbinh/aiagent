package com.agentworkspace.session.api;

import com.agentworkspace.agent.domain.AgentCapabilities;
import com.agentworkspace.session.domain.AgentMessageDocument;
import com.agentworkspace.session.domain.AgentSessionDocument;
import com.agentworkspace.session.domain.PermissionRecord;
import com.agentworkspace.session.domain.SessionStatus;
import java.time.Instant;
import java.util.List;

public record SessionDetailResponse(
        String id,
        String taskId,
        String taskKey,
        String workspaceId,
        String provider,
        String externalSessionId,
        SessionStatus status,
        String workspacePath,
        String branchName,
        Long processId,
        AgentCapabilities capabilities,
        List<MessageResponse> messages,
        List<PermissionRecord> permissions,
        List<PermissionRecord> pendingPermissions,
        Instant startedAt,
        Instant endedAt,
        Instant lastActivityAt,
        String errorCode,
        String errorMessage
) {
    public static SessionDetailResponse from(
            final AgentSessionDocument doc,
            final List<AgentMessageDocument> messageDocs
    ) {
        final List<MessageResponse> messages = messageDocs != null
                ? messageDocs.stream().map(MessageResponse::from).toList()
                : List.of();
        final List<PermissionRecord> allPermissions = doc.getPermissions() != null
                ? List.copyOf(doc.getPermissions())
                : List.of();
        final List<PermissionRecord> pending = allPermissions.stream()
                .filter(PermissionRecord::isPending)
                .toList();

        return new SessionDetailResponse(
                doc.getId(),
                doc.getTaskId(),
                doc.getTaskKey(),
                doc.getWorkspaceId(),
                doc.getProvider(),
                doc.getExternalSessionId(),
                doc.getStatus(),
                doc.getWorkspacePath(),
                doc.getBranchName(),
                doc.getProcessId(),
                doc.getCapabilities(),
                messages,
                allPermissions,
                pending,
                doc.getStartedAt(),
                doc.getEndedAt(),
                doc.getLastActivityAt(),
                doc.getErrorCode(),
                doc.getErrorMessage()
        );
    }
}
