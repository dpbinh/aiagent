package com.agentworkspace.common.exception;

import com.agentworkspace.common.config.CorrelationIdFilter;
import jakarta.validation.ConstraintViolationException;
import java.time.Instant;
import java.util.LinkedHashMap;
import java.util.Map;
import java.util.UUID;
import lombok.extern.slf4j.Slf4j;
import org.slf4j.MDC;
import org.springframework.http.HttpStatus;
import org.springframework.http.ResponseEntity;
import org.springframework.http.converter.HttpMessageNotReadableException;
import org.springframework.validation.FieldError;
import org.springframework.web.bind.MethodArgumentNotValidException;
import org.springframework.web.bind.annotation.ExceptionHandler;
import org.springframework.web.bind.annotation.RestControllerAdvice;

@Slf4j
@RestControllerAdvice
public class GlobalExceptionHandler {

    @ExceptionHandler(ResourceNotFoundException.class)
    public ResponseEntity<ApiErrorResponse> handleNotFound(final ResourceNotFoundException ex) {
        log.warn("Resource not found: {} ({})", ex.getResourceType(), ex.getResourceId());
        return buildResponse(HttpStatus.NOT_FOUND, "RESOURCE_NOT_FOUND", ex.getMessage(), Map.of());
    }

    @ExceptionHandler(TaskTransitionException.class)
    public ResponseEntity<ApiErrorResponse> handleTaskTransition(final TaskTransitionException ex) {
        log.warn("Invalid task transition [{}]: {}", ex.getErrorCode(), ex.getMessage());
        return buildResponse(ex.getStatus(), ex.getErrorCode(), ex.getMessage(), Map.of());
    }

    @ExceptionHandler(WorkspaceException.class)
    public ResponseEntity<ApiErrorResponse> handleWorkspace(final WorkspaceException ex) {
        log.error("Workspace error [{}]", ex.getErrorCode(), ex);
        return buildResponse(HttpStatus.BAD_REQUEST, ex.getErrorCode(), ex.getMessage(), Map.of());
    }

    @ExceptionHandler(SessionException.class)
    public ResponseEntity<ApiErrorResponse> handleSession(final SessionException ex) {
        log.warn("Session error [{}]: {}", ex.getErrorCode(), ex.getMessage());
        return buildResponse(ex.getStatus(), ex.getErrorCode(), ex.getMessage(), Map.of());
    }

    @ExceptionHandler(UnsupportedOperationException.class)
    public ResponseEntity<ApiErrorResponse> handleUnsupportedOperation(final UnsupportedOperationException ex) {
        log.warn("Unsupported operation: {}", ex.getMessage());
        return buildResponse(HttpStatus.CONFLICT, "UNSUPPORTED_CAPABILITY", ex.getMessage(), Map.of());
    }

    @ExceptionHandler(MethodArgumentNotValidException.class)
    public ResponseEntity<ApiErrorResponse> handleValidation(final MethodArgumentNotValidException ex) {
        final Map<String, String> fieldErrors = new LinkedHashMap<>();
        for (final FieldError error : ex.getBindingResult().getFieldErrors()) {
            fieldErrors.put(error.getField(), error.getDefaultMessage() != null ? error.getDefaultMessage() : "Invalid value");
        }
        log.warn("Validation failed for {} fields", fieldErrors.size());
        return buildResponse(HttpStatus.BAD_REQUEST, "VALIDATION_ERROR", "Request validation failed", fieldErrors);
    }

    @ExceptionHandler(ConstraintViolationException.class)
    public ResponseEntity<ApiErrorResponse> handleConstraintViolation(final ConstraintViolationException ex) {
        final Map<String, String> details = new LinkedHashMap<>();
        ex.getConstraintViolations().forEach(violation ->
                details.put(violation.getPropertyPath().toString(), violation.getMessage()));
        log.warn("Constraint violation: {} violations", details.size());
        return buildResponse(HttpStatus.BAD_REQUEST, "VALIDATION_ERROR", "Constraint violation", details);
    }

    @ExceptionHandler(HttpMessageNotReadableException.class)
    public ResponseEntity<ApiErrorResponse> handleUnreadableBody(final HttpMessageNotReadableException ex) {
        log.warn("Malformed request payload", ex);
        return buildResponse(HttpStatus.BAD_REQUEST, "MALFORMED_REQUEST", "Request body is invalid or unreadable", Map.of());
    }

    @ExceptionHandler(IllegalArgumentException.class)
    public ResponseEntity<ApiErrorResponse> handleIllegalArgument(final IllegalArgumentException ex) {
        log.warn("Illegal argument: {}", ex.getMessage());
        return buildResponse(HttpStatus.BAD_REQUEST, "BAD_REQUEST", ex.getMessage(), Map.of());
    }

    private ResponseEntity<ApiErrorResponse> buildResponse(
            final HttpStatus status,
            final String code,
            final String message,
            final Map<String, String> details
    ) {
        final String correlationId = resolveCorrelationId();
        final ApiErrorResponse body = new ApiErrorResponse(code, message, correlationId, Instant.now(), details);
        return ResponseEntity.status(status).body(body);
    }

    private String resolveCorrelationId() {
        final String fromMdc = MDC.get(CorrelationIdFilter.CORRELATION_ID_MDC_KEY);
        return (fromMdc != null && !fromMdc.isBlank()) ? fromMdc : UUID.randomUUID().toString();
    }
}
