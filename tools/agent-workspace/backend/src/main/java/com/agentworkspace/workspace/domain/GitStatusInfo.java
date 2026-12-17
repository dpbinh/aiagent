package com.agentworkspace.workspace.domain;

import java.util.List;

public record GitStatusInfo(
        String branchName,
        String worktreePath,
        boolean dirty,
        int ahead,
        int behind,
        List<GitCommitInfo> recentCommits
) {
    public GitStatusInfo {
        recentCommits = recentCommits != null ? List.copyOf(recentCommits) : List.of();
    }
}
