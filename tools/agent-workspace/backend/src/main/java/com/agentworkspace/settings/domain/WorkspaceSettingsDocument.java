package com.agentworkspace.settings.domain;

import java.time.Instant;
import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.LinkedHashSet;
import java.util.List;
import java.util.Map;
import java.util.Set;
import lombok.Getter;
import lombok.NoArgsConstructor;
import lombok.Setter;
import org.springframework.data.annotation.Id;
import org.springframework.data.mongodb.core.mapping.Document;

@Document(collection = "workspace_settings")
@Getter
@Setter
@NoArgsConstructor
public class WorkspaceSettingsDocument {

    public static final String DEFAULT_ID = "default";

    @Id
    private String id = DEFAULT_ID;

    private String defaultRepositoryId;

    private String defaultProvider = "ANTIGRAVITY";

    private String cliExecutable = "agy";

    private List<String> cliArgs = new ArrayList<>();

    private String workspaceRoot = "/workspaces";

    private int maxConcurrentSessions = 3;

    private boolean autoStartOnInProgress = true;

    private Set<String> secretEnvNames = new LinkedHashSet<>();

    /**
     * Write-only storage for secret environment values.
     * Must NEVER be serialized in API responses or written to logs.
     */
    private Map<String, String> secretEnvValues = new LinkedHashMap<>();

    private Instant updatedAt;

    @Override
    public String toString() {
        return "WorkspaceSettingsDocument{"
                + "id='" + id + '\''
                + ", defaultRepositoryId='" + defaultRepositoryId + '\''
                + ", defaultProvider='" + defaultProvider + '\''
                + ", cliExecutable='" + cliExecutable + '\''
                + ", workspaceRoot='" + workspaceRoot + '\''
                + ", maxConcurrentSessions=" + maxConcurrentSessions
                + ", autoStartOnInProgress=" + autoStartOnInProgress
                + ", secretEnvNames=" + secretEnvNames
                + ", updatedAt=" + updatedAt
                + '}';
    }
}
