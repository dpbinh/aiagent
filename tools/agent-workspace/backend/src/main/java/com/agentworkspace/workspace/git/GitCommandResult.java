package com.agentworkspace.workspace.git;

public record GitCommandResult(
        int exitCode,
        String stdout,
        String stderr
) {
    public boolean isSuccess() {
        return exitCode == 0;
    }
}
