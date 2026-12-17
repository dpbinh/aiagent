package com.agentworkspace.workspace.domain;

import java.time.Instant;

public record GitCommitInfo(
        String hash,
        String author,
        Instant timestamp,
        String message
) {
}
