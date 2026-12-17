package com.agentworkspace.session.api;

import jakarta.validation.constraints.NotBlank;

public record ResolvePermissionRequest(
        @NotBlank(message = "requestId must not be blank")
        String requestId,

        @NotBlank(message = "decision must not be blank")
        String decision,

        String optionId,

        String note
) {
}
