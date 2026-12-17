package com.agentworkspace.common.exception;

import org.springframework.http.HttpStatus;

public class SessionException extends RuntimeException {

    private final String errorCode;
    private final HttpStatus status;

    public SessionException(final String errorCode, final String message, final HttpStatus status) {
        super(message);
        this.errorCode = errorCode;
        this.status = status;
    }

    public SessionException(final String errorCode, final String message, final HttpStatus status, final Throwable cause) {
        super(message, cause);
        this.errorCode = errorCode;
        this.status = status;
    }

    public String getErrorCode() {
        return errorCode;
    }

    public HttpStatus getStatus() {
        return status;
    }
}
