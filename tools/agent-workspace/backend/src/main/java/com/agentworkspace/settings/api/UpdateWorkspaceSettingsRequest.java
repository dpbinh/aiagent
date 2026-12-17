package com.agentworkspace.settings.api;

import jakarta.validation.constraints.Max;
import jakarta.validation.constraints.Min;
import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.Size;
import java.util.List;
import java.util.Map;
import java.util.Set;

public record UpdateWorkspaceSettingsRequest(
        String defaultRepositoryId,

        @NotBlank(message = "Default provider is required")
        @Size(max = 64, message = "Default provider must not exceed 64 characters")
        String defaultProvider,

        @NotBlank(message = "CLI executable is required")
        @Size(max = 256, message = "CLI executable must not exceed 256 characters")
        String cliExecutable,

        List<String> cliArgs,

        @NotBlank(message = "Workspace root is required")
        @Size(max = 500, message = "Workspace root must not exceed 500 characters")
        String workspaceRoot,

        @Min(value = 1, message = "maxConcurrentSessions must be at least 1")
        @Max(value = 20, message = "maxConcurrentSessions must not exceed 20")
        int maxConcurrentSessions,

        boolean autoStartOnInProgress,

        /**
         * Write-only secret values to set or update (key = env var name, value = secret).
         * Never returned in responses and never logged.
         */
        Map<String, String> secretEnvValues,

        /**
         * Secret environment variable names to remove.
         */
        Set<String> removeSecretEnvNames
) {
    @Override
    public String toString() {
        return "UpdateWorkspaceSettingsRequest{"
                + "defaultRepositoryId='" + defaultRepositoryId + '\''
                + ", defaultProvider='" + defaultProvider + '\''
                + ", cliExecutable='" + cliExecutable + '\''
                + ", workspaceRoot='" + workspaceRoot + '\''
                + ", maxConcurrentSessions=" + maxConcurrentSessions
                + ", autoStartOnInProgress=" + autoStartOnInProgress
                + ", secretKeysUpdated=" + (secretEnvValues != null ? secretEnvValues.keySet() : Set.of())
                + ", removeSecretEnvNames=" + (removeSecretEnvNames != null ? removeSecretEnvNames : Set.of())
                + '}';
    }
}
