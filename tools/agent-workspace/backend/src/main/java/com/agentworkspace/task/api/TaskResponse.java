package com.agentworkspace.task.api;

import com.agentworkspace.task.domain.TaskDocument;
import com.agentworkspace.task.domain.TaskPriority;
import com.agentworkspace.task.domain.TaskStatus;
import java.time.Instant;
import java.util.List;

public record TaskResponse(
        String id,
        String boardId,
        String taskKey,
        String title,
        String description,
        TaskStatus status,
        TaskPriority priority,
        List<String> labels,
        int order,
        String repositoryId,
        String activeSessionId,
        ActiveSessionSummary activeSession,
        String createdBy,
        Instant createdAt,
        Instant updatedAt
) {
    public static TaskResponse from(final TaskDocument doc, final ActiveSessionSummary activeSession) {
        final List<String> safeLabels = doc.getLabels() != null ? List.copyOf(doc.getLabels()) : List.of();
        return new TaskResponse(
                doc.getId(),
                doc.getBoardId(),
                doc.getTaskKey(),
                doc.getTitle(),
                doc.getDescription(),
                doc.getStatus(),
                doc.getPriority(),
                safeLabels,
                doc.getOrder(),
                doc.getRepositoryId(),
                doc.getActiveSessionId(),
                activeSession,
                doc.getCreatedBy(),
                doc.getCreatedAt(),
                doc.getUpdatedAt()
        );
    }
}
