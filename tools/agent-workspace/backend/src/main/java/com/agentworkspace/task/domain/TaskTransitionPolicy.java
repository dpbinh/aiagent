package com.agentworkspace.task.domain;

import com.agentworkspace.common.exception.TaskTransitionException;
import java.util.EnumMap;
import java.util.EnumSet;
import java.util.Map;
import java.util.Set;
import org.springframework.http.HttpStatus;
import org.springframework.stereotype.Component;

@Component
public class TaskTransitionPolicy {

    private static final Map<TaskStatus, Set<TaskStatus>> ALLOWED_TRANSITIONS = createTransitionMatrix();

    private static Map<TaskStatus, Set<TaskStatus>> createTransitionMatrix() {
        final Map<TaskStatus, Set<TaskStatus>> matrix = new EnumMap<>(TaskStatus.class);
        matrix.put(TaskStatus.BACKLOG, EnumSet.of(TaskStatus.TODO));
        matrix.put(TaskStatus.TODO, EnumSet.of(TaskStatus.BACKLOG, TaskStatus.IN_PROGRESS));
        matrix.put(TaskStatus.IN_PROGRESS, EnumSet.of(TaskStatus.REVIEW, TaskStatus.TODO));
        matrix.put(TaskStatus.REVIEW, EnumSet.of(TaskStatus.DONE, TaskStatus.IN_PROGRESS));
        matrix.put(TaskStatus.DONE, EnumSet.noneOf(TaskStatus.class));
        return Map.copyOf(matrix);
    }

    public boolean isTransitionAllowed(final TaskStatus from, final TaskStatus to) {
        if (from == null || to == null) {
            return false;
        }
        if (from == to) {
            return true;
        }
        return ALLOWED_TRANSITIONS.getOrDefault(from, Set.of()).contains(to);
    }

    public void validate(final TaskStatus from, final TaskStatus to, final SessionAction sessionAction) {
        validate(from, to, sessionAction, true);
    }

    public void validate(
            final TaskStatus from,
            final TaskStatus to,
            final SessionAction sessionAction,
            final boolean hasActiveSession
    ) {
        if (from == null || to == null) {
            throw new TaskTransitionException(
                    "INVALID_TASK_TRANSITION",
                    "Both current status and target status must be provided",
                    HttpStatus.BAD_REQUEST
            );
        }
        if (from == to) {
            return;
        }
        if (!isTransitionAllowed(from, to)) {
            final String reason = buildRejectionMessage(from, to);
            throw new TaskTransitionException("INVALID_TASK_TRANSITION", reason, HttpStatus.CONFLICT);
        }
        if (from == TaskStatus.IN_PROGRESS && to == TaskStatus.TODO && hasActiveSession && sessionAction == null) {
            throw new TaskTransitionException(
                    "SESSION_ACTION_REQUIRED",
                    "Moving a task from IN_PROGRESS back to TODO requires an explicit sessionAction (STOP or KEEP_RUNNING)",
                    HttpStatus.BAD_REQUEST
            );
        }
    }

    private String buildRejectionMessage(final TaskStatus from, final TaskStatus to) {
        if (from == TaskStatus.IN_PROGRESS && to == TaskStatus.DONE) {
            return "Tasks cannot jump directly from IN_PROGRESS to DONE; move to REVIEW for human confirmation first";
        }
        if (from == TaskStatus.DONE) {
            return "Tasks in DONE status cannot transition to " + to;
        }
        return "Transition from " + from + " to " + to + " is not permitted";
    }
}
