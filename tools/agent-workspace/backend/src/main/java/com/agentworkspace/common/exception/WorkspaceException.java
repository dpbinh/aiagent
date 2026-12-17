package com.agentworkspace.common.exception;

public class WorkspaceException extends RuntimeException {

    private final String errorCode;

    public WorkspaceException(final String errorCode, final String message) {
        super(message);
        this.errorCode = errorCode;
    }

    public WorkspaceException(final String errorCode, final String message, final Throwable cause) {
        super(message, cause);
        this.errorCode = errorCode;
    }

    public String getErrorCode() {
        return errorCode;
    }
}
