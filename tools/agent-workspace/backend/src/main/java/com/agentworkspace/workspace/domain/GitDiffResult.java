package com.agentworkspace.workspace.domain;

public record GitDiffResult(
        String filePath,
        FileChangeStatus status,
        String diff,
        boolean binary
) {
}
