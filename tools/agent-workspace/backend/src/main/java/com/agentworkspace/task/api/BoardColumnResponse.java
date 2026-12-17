package com.agentworkspace.task.api;

import com.agentworkspace.task.domain.TaskStatus;
import java.util.List;

public record BoardColumnResponse(
        TaskStatus status,
        List<TaskResponse> tasks
) {
    public BoardColumnResponse {
        tasks = tasks != null ? List.copyOf(tasks) : List.of();
    }
}
