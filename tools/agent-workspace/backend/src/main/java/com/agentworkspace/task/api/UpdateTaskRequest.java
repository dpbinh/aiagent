package com.agentworkspace.task.api;

import com.agentworkspace.task.domain.TaskPriority;
import jakarta.validation.constraints.Min;
import jakarta.validation.constraints.Size;
import java.util.List;

public record UpdateTaskRequest(
        @Size(max = 200, message = "Task title must not exceed 200 characters")
        String title,

        @Size(max = 10000, message = "Task description must not exceed 10000 characters")
        String description,

        TaskPriority priority,

        List<@Size(max = 40, message = "Label must not exceed 40 characters") String> labels,

        String repositoryId,

        @Min(value = 0, message = "Order must be non-negative")
        Integer order
) {
}
