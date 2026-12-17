package com.agentworkspace.session.api;

import jakarta.validation.constraints.NotBlank;

public record SendMessageRequest(
        @NotBlank(message = "Message content must not be blank")
        String content
) {
}
