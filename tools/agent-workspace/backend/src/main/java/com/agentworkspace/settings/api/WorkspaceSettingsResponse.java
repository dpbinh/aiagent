package com.agentworkspace.settings.api;

import com.agentworkspace.settings.domain.WorkspaceSettingsDocument;
import java.time.Instant;
import java.util.List;

public record WorkspaceSettingsResponse(
        String id,
        String defaultRepositoryId,
        String defaultProvider,
        String cliExecutable,
        List<String> cliArgs,
        String workspaceRoot,
        int maxConcurrentSessions,
        boolean autoStartOnInProgress,
        List<String> secretEnvNames,
        Instant updatedAt
) {
    public static WorkspaceSettingsResponse from(final WorkspaceSettingsDocument doc) {
        final List<String> args = doc.getCliArgs() != null ? List.copyOf(doc.getCliArgs()) : List.of();
        final List<String> secretNames = doc.getSecretEnvNames() != null
                ? doc.getSecretEnvNames().stream().sorted().toList()
                : List.of();
        return new WorkspaceSettingsResponse(
                doc.getId(),
                doc.getDefaultRepositoryId(),
                doc.getDefaultProvider(),
                doc.getCliExecutable(),
                args,
                doc.getWorkspaceRoot(),
                doc.getMaxConcurrentSessions(),
                doc.isAutoStartOnInProgress(),
                secretNames,
                doc.getUpdatedAt()
        );
    }
}
