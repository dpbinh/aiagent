package com.agentworkspace.task.application;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.eq;
import static org.mockito.ArgumentMatchers.isNull;
import static org.mockito.Mockito.never;
import static org.mockito.Mockito.times;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;

import com.agentworkspace.common.counter.SequenceCounterService;
import com.agentworkspace.common.exception.TaskTransitionException;
import com.agentworkspace.task.api.ActiveSessionSummary;
import com.agentworkspace.task.api.BoardResponse;
import com.agentworkspace.task.api.CreateTaskRequest;
import com.agentworkspace.task.api.TaskResponse;
import com.agentworkspace.task.api.TransitionTaskRequest;
import com.agentworkspace.task.api.TransitionTaskResponse;
import com.agentworkspace.task.domain.IdempotencyKeyDocument;
import com.agentworkspace.task.domain.SessionAction;
import com.agentworkspace.task.domain.TaskDocument;
import com.agentworkspace.task.domain.TaskPriority;
import com.agentworkspace.task.domain.TaskStatus;
import com.agentworkspace.task.domain.TaskTransitionPolicy;
import com.agentworkspace.task.infrastructure.IdempotencyKeyMongoRepository;
import com.agentworkspace.task.infrastructure.TaskMongoRepository;
import java.time.Instant;
import java.util.List;
import java.util.Optional;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.extension.ExtendWith;
import org.mockito.Mock;
import org.mockito.junit.jupiter.MockitoExtension;

@ExtendWith(MockitoExtension.class)
class TaskServiceTest {

    @Mock
    private TaskMongoRepository taskRepository;

    @Mock
    private IdempotencyKeyMongoRepository idempotencyKeyRepository;

    @Mock
    private SequenceCounterService sequenceCounterService;

    @Mock
    private TaskSessionTrigger taskSessionTrigger;

    private TaskService taskService;

    @BeforeEach
    void setUp() {
        taskService = new TaskService(
                taskRepository,
                idempotencyKeyRepository,
                sequenceCounterService,
                new TaskTransitionPolicy(),
                taskSessionTrigger
        );
    }

    @Test
    void shouldCreateTaskWithSequentialKey() {
        when(taskRepository.countByBoardIdAndStatus("default", TaskStatus.TODO)).thenReturn(0L);
        when(sequenceCounterService.nextTaskKey()).thenReturn("TASK-101");
        when(taskRepository.save(any(TaskDocument.class))).thenAnswer(inv -> inv.getArgument(0));

        final TaskResponse response = taskService.createTask(new CreateTaskRequest(
                null,
                "Implement login",
                "Add OAuth2 login flow",
                TaskStatus.TODO,
                TaskPriority.HIGH,
                List.of("backend", "auth"),
                "repo-1"
        ));

        assertThat(response.taskKey()).isEqualTo("TASK-101");
        assertThat(response.boardId()).isEqualTo("default");
        assertThat(response.status()).isEqualTo(TaskStatus.TODO);
        assertThat(response.priority()).isEqualTo(TaskPriority.HIGH);
        assertThat(response.labels()).containsExactly("backend", "auth");
    }

    @Test
    void shouldTriggerSessionOnTodoToInProgressAndPreventDuplicateOnReplay() {
        final TaskDocument task = buildTask("task-1", "TASK-101", TaskStatus.TODO);
        when(taskRepository.findById("task-1")).thenReturn(Optional.of(task));
        when(idempotencyKeyRepository.findById("idem-1")).thenReturn(Optional.empty());
        when(taskSessionTrigger.onTaskMovedToInProgress(task, true)).thenReturn(Optional.of("sess-1"));
        when(taskSessionTrigger.findActiveSessionSummary("sess-1")).thenReturn(Optional.empty());
        when(taskRepository.save(any(TaskDocument.class))).thenAnswer(inv -> inv.getArgument(0));

        final TransitionTaskRequest request = new TransitionTaskRequest(
                TaskStatus.IN_PROGRESS,
                0,
                null,
                "idem-1",
                true
        );

        final TransitionTaskResponse first = taskService.transitionTask("task-1", request);
        assertThat(first.idempotentReplay()).isFalse();
        assertThat(first.sessionId()).isEqualTo("sess-1");
        assertThat(first.task().status()).isEqualTo(TaskStatus.IN_PROGRESS);
        assertThat(first.task().activeSessionId()).isEqualTo("sess-1");

        // Second call with same idempotencyKey replays without invoking trigger again
        when(idempotencyKeyRepository.findById("idem-1")).thenReturn(Optional.of(
                new IdempotencyKeyDocument("idem-1", "task-1", TaskStatus.IN_PROGRESS, "sess-1", Instant.now())
        ));

        final TransitionTaskResponse replay = taskService.transitionTask("task-1", request);
        assertThat(replay.idempotentReplay()).isTrue();
        assertThat(replay.sessionId()).isEqualTo("sess-1");
        verify(taskSessionTrigger, times(1)).onTaskMovedToInProgress(any(), eq(true));
    }

    @Test
    void shouldClearActiveSessionWhenMovingInProgressToTodoWithStopAction() {
        final TaskDocument task = buildTask("task-2", "TASK-102", TaskStatus.IN_PROGRESS);
        task.setActiveSessionId("sess-2");

        when(taskRepository.findById("task-2")).thenReturn(Optional.of(task));
        when(taskRepository.countByBoardIdAndStatus("default", TaskStatus.TODO)).thenReturn(1L);
        when(taskRepository.save(any(TaskDocument.class))).thenAnswer(inv -> inv.getArgument(0));

        final TransitionTaskResponse response = taskService.transitionTask(
                "task-2",
                new TransitionTaskRequest(TaskStatus.TODO, null, SessionAction.STOP, null)
        );

        assertThat(response.task().status()).isEqualTo(TaskStatus.TODO);
        assertThat(response.task().activeSessionId()).isNull();
        verify(taskSessionTrigger).onTaskLeftInProgress(task, SessionAction.STOP);
        verify(taskSessionTrigger, never()).onTaskMovedToInProgress(any(), any());
    }

    @Test
    void shouldStopAndClearActiveSessionWhenMovingInProgressToReviewWithStopAction() {
        final TaskDocument task = buildTask("task-3", "TASK-103", TaskStatus.IN_PROGRESS);
        task.setActiveSessionId("sess-3");

        when(taskRepository.findById("task-3")).thenReturn(Optional.of(task));
        when(taskRepository.countByBoardIdAndStatus("default", TaskStatus.REVIEW)).thenReturn(0L);
        when(taskRepository.save(any(TaskDocument.class))).thenAnswer(inv -> inv.getArgument(0));

        final TransitionTaskResponse response = taskService.transitionTask(
                "task-3",
                new TransitionTaskRequest(TaskStatus.REVIEW, null, SessionAction.STOP, null)
        );

        assertThat(response.task().status()).isEqualTo(TaskStatus.REVIEW);
        assertThat(response.task().activeSessionId()).isNull();
        assertThat(response.sessionId()).isNull();
        verify(taskSessionTrigger).onTaskLeftInProgress(task, SessionAction.STOP);
    }

    @Test
    void shouldAllowInProgressToTodoWithoutSessionActionWhenNoActiveSessionExists() {
        final TaskDocument task = buildTask("task-4", "TASK-104", TaskStatus.IN_PROGRESS);
        task.setActiveSessionId(null);

        when(taskRepository.findById("task-4")).thenReturn(Optional.of(task));
        when(taskRepository.countByBoardIdAndStatus("default", TaskStatus.TODO)).thenReturn(0L);
        when(taskRepository.save(any(TaskDocument.class))).thenAnswer(inv -> inv.getArgument(0));

        final TransitionTaskResponse response = taskService.transitionTask(
                "task-4",
                new TransitionTaskRequest(TaskStatus.TODO, null, null, null)
        );

        assertThat(response.task().status()).isEqualTo(TaskStatus.TODO);
        verify(taskSessionTrigger, never()).onTaskLeftInProgress(any(), any());
    }

    @Test
    void shouldRequireSessionActionWhenMovingInProgressToTodoWithRunningSession() {
        final TaskDocument task = buildTask("task-5", "TASK-105", TaskStatus.IN_PROGRESS);
        task.setActiveSessionId("sess-5");

        when(taskRepository.findById("task-5")).thenReturn(Optional.of(task));
        when(taskSessionTrigger.findActiveSessionSummary("sess-5")).thenReturn(Optional.of(
                new ActiveSessionSummary("sess-5", "RUNNING", "MOCK", Instant.now(), false)
        ));

        assertThatThrownBy(() -> taskService.transitionTask(
                "task-5",
                new TransitionTaskRequest(TaskStatus.TODO, null, null, null)
        ))
                .isInstanceOf(TaskTransitionException.class)
                .hasMessageContaining("sessionAction");
        verify(taskSessionTrigger, never()).onTaskLeftInProgress(any(), isNull());
    }

    @Test
    void shouldReturnAllFiveKanbanColumnsGroupedByStatus() {
        final TaskDocument t1 = buildTask("task-1", "TASK-101", TaskStatus.BACKLOG);
        final TaskDocument t2 = buildTask("task-2", "TASK-102", TaskStatus.IN_PROGRESS);
        when(taskRepository.findByBoardIdOrderByStatusAscOrderAsc("default")).thenReturn(List.of(t1, t2));

        final BoardResponse board = taskService.getBoard("default");

        assertThat(board.boardId()).isEqualTo("default");
        assertThat(board.columns()).hasSize(5);
        assertThat(board.columns().get(0).status()).isEqualTo(TaskStatus.BACKLOG);
        assertThat(board.columns().get(0).tasks()).hasSize(1);
        assertThat(board.columns().get(2).status()).isEqualTo(TaskStatus.IN_PROGRESS);
        assertThat(board.columns().get(2).tasks()).hasSize(1);
    }

    private TaskDocument buildTask(final String id, final String taskKey, final TaskStatus status) {
        final TaskDocument doc = new TaskDocument();
        doc.setId(id);
        doc.setBoardId("default");
        doc.setTaskKey(taskKey);
        doc.setTitle("Sample task");
        doc.setStatus(status);
        doc.setPriority(TaskPriority.MEDIUM);
        doc.setOrder(0);
        doc.setCreatedAt(Instant.now());
        doc.setUpdatedAt(Instant.now());
        return doc;
    }
}
