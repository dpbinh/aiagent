package com.agentworkspace.workspace.domain;

public record WorktreeInfo(
        String worktreePath,
        String branchName,
        String baseBranch
) {
}
