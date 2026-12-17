package com.agentworkspace.task.api;

import java.util.List;

public record BoardResponse(
        String boardId,
        List<BoardColumnResponse> columns
) {
    public BoardResponse {
        columns = columns != null ? List.copyOf(columns) : List.of();
    }
}
