package com.agentworkspace.session.domain;

import com.agentworkspace.agent.domain.AgentCapabilities;
import java.time.Instant;
import java.util.ArrayList;
import java.util.List;
import lombok.Getter;
import lombok.NoArgsConstructor;
import lombok.Setter;
import org.springframework.data.annotation.Id;
import org.springframework.data.mongodb.core.index.CompoundIndex;
import org.springframework.data.mongodb.core.mapping.Document;

@Document(collection = "agent_sessions")
@CompoundIndex(name = "idx_session_task_started", def = "{'taskId': 1, 'startedAt': -1}")
@Getter
@Setter
@NoArgsConstructor
public class AgentSessionDocument {

    @Id
    private String id;

    private String taskId;

    private String taskKey;

    private String workspaceId = "default";

    private String provider;

    private String externalSessionId;

    private SessionStatus status = SessionStatus.CREATED;

    private String workspacePath;

    private String branchName;

    private Long processId;

    private AgentCapabilities capabilities = AgentCapabilities.none();

    private List<PermissionRecord> permissions = new ArrayList<>();

    private Instant startedAt;

    private Instant endedAt;

    private Instant lastActivityAt;

    private String errorCode;

    private String errorMessage;
}
