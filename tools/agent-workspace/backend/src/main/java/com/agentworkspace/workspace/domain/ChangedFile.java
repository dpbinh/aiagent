package com.agentworkspace.workspace.domain;

public record ChangedFile(
        String path,
        String oldPath,
        FileChangeStatus status,
        boolean untracked
) {
}
