package com.agentworkspace.repository.api;

import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.Size;

public record CreateRepositoryRequest(
        @NotBlank(message = "Repository name is required")
        @Size(max = 120, message = "Repository name must not exceed 120 characters")
        String name,

        @Size(max = 500, message = "Clone URL must not exceed 500 characters")
        String cloneUrl,

        @Size(max = 500, message = "Local path must not exceed 500 characters")
        String localPath,

        @NotBlank(message = "Default branch is required")
        @Size(max = 120, message = "Default branch must not exceed 120 characters")
        String defaultBranch,

        @Size(max = 120, message = "Credential ref must not exceed 120 characters")
        String credentialRef
) {
}
