package com.agentworkspace.task.domain;

import java.time.Instant;
import java.util.ArrayList;
import java.util.List;
import lombok.Getter;
import lombok.NoArgsConstructor;
import lombok.Setter;
import org.springframework.data.annotation.Id;
import org.springframework.data.mongodb.core.index.CompoundIndex;
import org.springframework.data.mongodb.core.index.Indexed;
import org.springframework.data.mongodb.core.mapping.Document;

@Document(collection = "tasks")
@CompoundIndex(name = "idx_board_status_order", def = "{'boardId': 1, 'status': 1, 'order': 1}")
@Getter
@Setter
@NoArgsConstructor
public class TaskDocument {

    public static final String DEFAULT_BOARD_ID = "default";

    @Id
    private String id;

    private String boardId = DEFAULT_BOARD_ID;

    @Indexed(unique = true)
    private String taskKey;

    private String title;

    private String description;

    private TaskStatus status = TaskStatus.BACKLOG;

    private TaskPriority priority = TaskPriority.MEDIUM;

    private List<String> labels = new ArrayList<>();

    private int order;

    private String repositoryId;

    private String activeSessionId;

    private String createdBy = "local-user";

    private Instant createdAt;

    private Instant updatedAt;
}
