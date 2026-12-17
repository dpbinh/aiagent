package com.agentworkspace.task.application;

import com.agentworkspace.common.counter.SequenceCounterService;
import com.agentworkspace.common.exception.ResourceNotFoundException;
import com.agentworkspace.common.exception.WorkspaceException;
import com.agentworkspace.task.api.ActiveSessionSummary;
import com.agentworkspace.task.api.BoardColumnResponse;
import com.agentworkspace.task.api.BoardResponse;
import com.agentworkspace.task.api.CreateTaskRequest;
import com.agentworkspace.task.api.TaskResponse;
import com.agentworkspace.task.api.TransitionTaskRequest;
import com.agentworkspace.task.api.TransitionTaskResponse;
import com.agentworkspace.task.api.UpdateTaskRequest;
import com.agentworkspace.task.domain.IdempotencyKeyDocument;
import com.agentworkspace.task.domain.SessionAction;
import com.agentworkspace.task.domain.TaskDocument;
import com.agentworkspace.task.domain.TaskPriority;
import com.agentworkspace.task.domain.TaskStatus;
import com.agentworkspace.task.domain.TaskTransitionPolicy;
import com.agentworkspace.task.infrastructure.IdempotencyKeyMongoRepository;
import com.agentworkspace.task.infrastructure.TaskMongoRepository;
import java.time.Instant;
import java.util.ArrayList;
import java.util.Comparator;
import java.util.EnumMap;
import java.util.List;
import java.util.Map;
import java.util.Optional;
import java.util.UUID;
import lombok.RequiredArgsConstructor;
import lombok.extern.slf4j.Slf4j;
import org.springframework.stereotype.Service;

@Slf4j
@Service
@RequiredArgsConstructor
public class TaskService {

    private final TaskMongoRepository taskRepository;
    private final IdempotencyKeyMongoRepository idempotencyKeyRepository;
    private final SequenceCounterService sequenceCounterService;
    private final TaskTransitionPolicy taskTransitionPolicy;
    private final TaskSessionTrigger taskSessionTrigger;

    public BoardResponse getBoard(final String boardId) {
        final String resolvedBoardId = resolveBoardId(boardId);
        final List<TaskDocument> allTasks = taskRepository.findByBoardIdOrderByStatusAscOrderAsc(resolvedBoardId);

        final Map<TaskStatus, List<TaskResponse>> grouped = new EnumMap<>(TaskStatus.class);
        for (final TaskStatus status : TaskStatus.values()) {
            grouped.put(status, new ArrayList<>());
        }

        allTasks.stream()
                .sorted(Comparator.comparingInt(TaskDocument::getOrder).thenComparing(TaskDocument::getCreatedAt))
                .forEach(doc -> grouped.get(doc.getStatus()).add(toTaskResponse(doc)));

        final List<BoardColumnResponse> columns = new ArrayList<>();
        for (final TaskStatus status : TaskStatus.values()) {
            columns.add(new BoardColumnResponse(status, grouped.get(status)));
        }
        return new BoardResponse(resolvedBoardId, columns);
    }

    public TaskResponse getTask(final String taskId) {
        final TaskDocument doc = findByIdOrThrow(taskId);
        return toTaskResponse(doc);
    }

    public TaskDocument findByIdOrThrow(final String taskId) {
        return taskRepository.findById(taskId)
                .orElseThrow(() -> new ResourceNotFoundException("Task", taskId));
    }

    public TaskResponse createTask(final CreateTaskRequest request) {
        final String boardId = resolveBoardId(request.boardId());
        final TaskStatus initialStatus = request.status() != null ? request.status() : TaskStatus.BACKLOG;
        if (initialStatus != TaskStatus.BACKLOG && initialStatus != TaskStatus.TODO) {
            throw new WorkspaceException(
                    "INVALID_INITIAL_STATUS",
                    "New tasks can only be created in BACKLOG or TODO status"
            );
        }

        final int nextOrder = (int) taskRepository.countByBoardIdAndStatus(boardId, initialStatus);
        final Instant now = Instant.now();

        final TaskDocument doc = new TaskDocument();
        doc.setId(UUID.randomUUID().toString());
        doc.setBoardId(boardId);
        doc.setTaskKey(sequenceCounterService.nextTaskKey());
        doc.setTitle(request.title().trim());
        doc.setDescription(request.description() != null ? request.description().trim() : "");
        doc.setStatus(initialStatus);
        doc.setPriority(request.priority() != null ? request.priority() : TaskPriority.MEDIUM);
        doc.setLabels(request.labels() != null ? new ArrayList<>(request.labels()) : new ArrayList<>());
        doc.setOrder(nextOrder);
        doc.setRepositoryId(trimToNull(request.repositoryId()));
        doc.setCreatedBy("local-user");
        doc.setCreatedAt(now);
        doc.setUpdatedAt(now);

        final TaskDocument saved = taskRepository.save(doc);
        log.info("Created task {} ({}) in status {}", saved.getId(), saved.getTaskKey(), saved.getStatus());
        return toTaskResponse(saved);
    }

    public TaskResponse updateTask(final String taskId, final UpdateTaskRequest request) {
        final TaskDocument doc = findByIdOrThrow(taskId);

        if (request.title() != null) {
            if (request.title().isBlank()) {
                throw new WorkspaceException("INVALID_TASK", "Task title must not be blank");
            }
            doc.setTitle(request.title().trim());
        }
        if (request.description() != null) {
            doc.setDescription(request.description().trim());
        }
        if (request.priority() != null) {
            doc.setPriority(request.priority());
        }
        if (request.labels() != null) {
            doc.setLabels(new ArrayList<>(request.labels()));
        }
        if (request.repositoryId() != null) {
            doc.setRepositoryId(trimToNull(request.repositoryId()));
        }
        if (request.order() != null) {
            doc.setOrder(request.order());
        }
        doc.setUpdatedAt(Instant.now());

        final TaskDocument saved = taskRepository.save(doc);
        log.info("Updated task {} ({})", saved.getId(), saved.getTaskKey());
        return toTaskResponse(saved);
    }

    public TransitionTaskResponse transitionTask(final String taskId, final TransitionTaskRequest request) {
        final TaskDocument task = findByIdOrThrow(taskId);
        final String idempotencyKey = trimToNull(request.idempotencyKey());

        if (idempotencyKey != null) {
            final Optional<IdempotencyKeyDocument> existingKey = idempotencyKeyRepository.findById(idempotencyKey);
            if (existingKey.isPresent()) {
                final IdempotencyKeyDocument replay = existingKey.get();
                log.info(
                        "Idempotent replay for task {} ({}) with key {}",
                        task.getId(),
                        task.getTaskKey(),
                        idempotencyKey
                );
                return new TransitionTaskResponse(toTaskResponse(task), replay.getResponseSessionId(), true);
            }
        }

        final TaskStatus previousStatus = task.getStatus();
        final TaskStatus targetStatus = request.targetStatus();
        final boolean hasActiveSession = previousStatus == TaskStatus.IN_PROGRESS
                && targetStatus == TaskStatus.TODO
                && hasActiveSession(task);
        taskTransitionPolicy.validate(previousStatus, targetStatus, request.sessionAction(), hasActiveSession);

        final int targetOrder = request.order() != null
                ? request.order()
                : (previousStatus == targetStatus
                        ? task.getOrder()
                        : (int) taskRepository.countByBoardIdAndStatus(task.getBoardId(), targetStatus));

        task.setStatus(targetStatus);
        task.setOrder(targetOrder);
        task.setUpdatedAt(Instant.now());

        String sessionId = task.getActiveSessionId();
        if (previousStatus != TaskStatus.IN_PROGRESS && targetStatus == TaskStatus.IN_PROGRESS) {
            final Optional<String> triggeredSessionId =
                    taskSessionTrigger.onTaskMovedToInProgress(task, request.startSession());
            if (triggeredSessionId.isPresent()) {
                sessionId = triggeredSessionId.get();
                task.setActiveSessionId(sessionId);
            }
        } else if (previousStatus == TaskStatus.IN_PROGRESS && targetStatus != TaskStatus.IN_PROGRESS) {
            if (request.sessionAction() != null) {
                taskSessionTrigger.onTaskLeftInProgress(task, request.sessionAction());
            }
            if (request.sessionAction() == SessionAction.STOP) {
                task.setActiveSessionId(null);
                sessionId = null;
            }
        }

        final TaskDocument saved = taskRepository.save(task);
        if (idempotencyKey != null) {
            idempotencyKeyRepository.save(new IdempotencyKeyDocument(
                    idempotencyKey,
                    saved.getId(),
                    targetStatus,
                    sessionId,
                    Instant.now()
            ));
        }

        log.info(
                "Transitioned task {} ({}) from {} to {} (sessionId={})",
                saved.getId(),
                saved.getTaskKey(),
                previousStatus,
                targetStatus,
                sessionId
        );
        return new TransitionTaskResponse(toTaskResponse(saved), sessionId, false);
    }

    private boolean hasActiveSession(final TaskDocument task) {
        final String activeSessionId = task.getActiveSessionId();
        if (activeSessionId == null || activeSessionId.isBlank()) {
            return false;
        }
        return taskSessionTrigger.findActiveSessionSummary(activeSessionId)
                .map(summary -> isActiveSessionStatus(summary.status()))
                .orElse(false);
    }

    private boolean isActiveSessionStatus(final String status) {
        return "CREATED".equals(status)
                || "STARTING".equals(status)
                || "RUNNING".equals(status)
                || "WAITING_FOR_INPUT".equals(status)
                || "STOPPING".equals(status);
    }

    private TaskResponse toTaskResponse(final TaskDocument doc) {
        final ActiveSessionSummary summary = (doc.getActiveSessionId() != null && !doc.getActiveSessionId().isBlank())
                ? taskSessionTrigger.findActiveSessionSummary(doc.getActiveSessionId()).orElse(null)
                : null;
        return TaskResponse.from(doc, summary);
    }

    private String resolveBoardId(final String boardId) {
        if (boardId == null || boardId.isBlank()) {
            return TaskDocument.DEFAULT_BOARD_ID;
        }
        return boardId.trim();
    }

    private String trimToNull(final String value) {
        if (value == null || value.isBlank()) {
            return null;
        }
        return value.trim();
    }
}
