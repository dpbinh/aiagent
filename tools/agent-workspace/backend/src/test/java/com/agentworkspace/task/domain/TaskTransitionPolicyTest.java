package com.agentworkspace.task.domain;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatCode;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

import com.agentworkspace.common.exception.TaskTransitionException;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.CsvSource;
import org.springframework.http.HttpStatus;

class TaskTransitionPolicyTest {

    private TaskTransitionPolicy policy;

    @BeforeEach
    void setUp() {
        policy = new TaskTransitionPolicy();
    }

    @ParameterizedTest
    @CsvSource({
            "BACKLOG, TODO",
            "TODO, BACKLOG",
            "TODO, IN_PROGRESS",
            "IN_PROGRESS, REVIEW",
            "REVIEW, DONE",
            "REVIEW, IN_PROGRESS",
            "BACKLOG, BACKLOG",
            "TODO, TODO",
            "IN_PROGRESS, IN_PROGRESS",
            "REVIEW, REVIEW",
            "DONE, DONE"
    })
    void shouldAllowValidTransitions(final TaskStatus from, final TaskStatus to) {
        assertThat(policy.isTransitionAllowed(from, to)).isTrue();
        assertThatCode(() -> policy.validate(from, to, null)).doesNotThrowAnyException();
    }

    @Test
    void shouldAllowInProgressToTodoWithExplicitSessionAction() {
        assertThatCode(() -> policy.validate(TaskStatus.IN_PROGRESS, TaskStatus.TODO, SessionAction.STOP))
                .doesNotThrowAnyException();
        assertThatCode(() -> policy.validate(TaskStatus.IN_PROGRESS, TaskStatus.TODO, SessionAction.KEEP_RUNNING))
                .doesNotThrowAnyException();
    }

    @Test
    void shouldRejectInProgressToTodoWithoutSessionActionWhenSessionActive() {
        assertThatThrownBy(() -> policy.validate(TaskStatus.IN_PROGRESS, TaskStatus.TODO, null, true))
                .isInstanceOf(TaskTransitionException.class)
                .satisfies(ex -> {
                    final TaskTransitionException transitionEx = (TaskTransitionException) ex;
                    assertThat(transitionEx.getStatus()).isEqualTo(HttpStatus.BAD_REQUEST);
                    assertThat(transitionEx.getErrorCode()).isEqualTo("SESSION_ACTION_REQUIRED");
                });
    }

    @Test
    void shouldAllowInProgressToTodoWithoutSessionActionWhenNoActiveSession() {
        assertThatCode(() -> policy.validate(TaskStatus.IN_PROGRESS, TaskStatus.TODO, null, false))
                .doesNotThrowAnyException();
    }

    @ParameterizedTest
    @CsvSource({
            "BACKLOG, IN_PROGRESS",
            "BACKLOG, REVIEW",
            "BACKLOG, DONE",
            "TODO, REVIEW",
            "TODO, DONE",
            "IN_PROGRESS, BACKLOG",
            "IN_PROGRESS, DONE",
            "REVIEW, BACKLOG",
            "REVIEW, TODO",
            "DONE, BACKLOG",
            "DONE, TODO",
            "DONE, IN_PROGRESS",
            "DONE, REVIEW"
    })
    void shouldRejectIllegalTransitionsWithConflict(final TaskStatus from, final TaskStatus to) {
        assertThat(policy.isTransitionAllowed(from, to)).isFalse();
        assertThatThrownBy(() -> policy.validate(from, to, SessionAction.STOP))
                .isInstanceOf(TaskTransitionException.class)
                .satisfies(ex -> {
                    final TaskTransitionException transitionEx = (TaskTransitionException) ex;
                    assertThat(transitionEx.getStatus()).isEqualTo(HttpStatus.CONFLICT);
                    assertThat(transitionEx.getErrorCode()).isEqualTo("INVALID_TASK_TRANSITION");
                });
    }
}
