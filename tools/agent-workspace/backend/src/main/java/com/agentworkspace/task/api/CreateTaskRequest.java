package com.agentworkspace.task.api;

import com.agentworkspace.task.domain.TaskPriority;
import com.agentworkspace.task.domain.TaskStatus;
import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.Size;
import java.util.List;

public record CreateTaskRequest(
        @Size(max = 64, message = "Board ID must not exceed 64 characters")
        String boardId,

        @NotBlank(message = "Task title is required")
        @Size(max = 200, message = "Task title must not exceed 200 characters")
        String title,

        @Size(max = 10000, message = "Task description must not exceed 10000 characters")
        String description,

        TaskStatus status,

        TaskPriority priority,

        List<@Size(max = 40, message = "Label must not exceed 40 characters") String> labels,

        String repositoryId
) {
}
