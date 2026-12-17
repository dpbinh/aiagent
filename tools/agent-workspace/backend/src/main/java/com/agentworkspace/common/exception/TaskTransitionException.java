package com.agentworkspace.common.exception;

import org.springframework.http.HttpStatus;

public class TaskTransitionException extends RuntimeException {

    private final HttpStatus status;
    private final String errorCode;

    public TaskTransitionException(final String errorCode, final String message, final HttpStatus status) {
        super(message);
        this.errorCode = errorCode;
        this.status = status;
    }

    public TaskTransitionException(final String message) {
        this("INVALID_TASK_TRANSITION", message, HttpStatus.CONFLICT);
    }

    public HttpStatus getStatus() {
        return status;
    }

    public String getErrorCode() {
        return errorCode;
    }
}
