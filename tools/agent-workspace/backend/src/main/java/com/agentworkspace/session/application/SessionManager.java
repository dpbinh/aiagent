package com.agentworkspace.session.application;

import com.agentworkspace.agent.acp.SandboxWsTransport;
import com.agentworkspace.agent.domain.AgentCapabilities;
import com.agentworkspace.agent.domain.AgentEventListener;
import com.agentworkspace.agent.domain.AgentRegistry;
import com.agentworkspace.agent.domain.AgentSessionConfig;
import com.agentworkspace.agent.domain.AgentSessionHandle;
import com.agentworkspace.agent.domain.CodingAgentClient;
import com.agentworkspace.agent.domain.PermissionRequest;
import com.agentworkspace.agent.domain.PermissionResponse;
import com.agentworkspace.agent.mock.MockAgentAdapter;
import com.agentworkspace.common.config.AppProperties;
import com.agentworkspace.common.exception.ResourceNotFoundException;
import com.agentworkspace.common.exception.SessionException;
import com.agentworkspace.common.exception.WorkspaceException;
import com.agentworkspace.event.application.EventService;
import com.agentworkspace.event.domain.EventEnvelope;
import com.agentworkspace.event.domain.EventType;
import com.agentworkspace.repository.application.RepositoryService;
import com.agentworkspace.repository.domain.RepositoryDocument;
import com.agentworkspace.session.api.CreateSessionRequest;
import com.agentworkspace.session.api.MessageResponse;
import com.agentworkspace.session.api.ResolvePermissionRequest;
import com.agentworkspace.session.api.SessionDetailResponse;
import com.agentworkspace.session.api.SessionSummaryResponse;
import com.agentworkspace.session.domain.AgentMessageDocument;
import com.agentworkspace.session.domain.AgentSessionDocument;
import com.agentworkspace.session.domain.DeliveryStatus;
import com.agentworkspace.session.domain.MessageRole;
import com.agentworkspace.session.domain.PermissionRecord;
import com.agentworkspace.session.domain.SessionStateMachine;
import com.agentworkspace.session.domain.SessionStatus;
import com.agentworkspace.session.infrastructure.AgentMessageMongoRepository;
import com.agentworkspace.session.infrastructure.AgentSessionMongoRepository;
import com.agentworkspace.settings.application.SettingsService;
import com.agentworkspace.settings.domain.WorkspaceSettingsDocument;
import com.agentworkspace.task.api.ActiveSessionSummary;
import com.agentworkspace.task.application.TaskSessionTrigger;
import com.agentworkspace.task.domain.SessionAction;
import com.agentworkspace.task.domain.TaskDocument;
import com.agentworkspace.task.infrastructure.TaskMongoRepository;
import com.agentworkspace.workspace.application.GitWorktreeService;
import com.agentworkspace.workspace.domain.ChangedFile;
import com.agentworkspace.workspace.domain.GitDiffResult;
import com.agentworkspace.workspace.domain.GitStatusInfo;
import com.agentworkspace.workspace.domain.WorktreeInfo;
import java.time.Instant;
import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.Optional;
import java.util.UUID;
import java.util.concurrent.ConcurrentHashMap;
import java.util.concurrent.Executor;
import java.util.concurrent.locks.ReentrantLock;
import lombok.extern.slf4j.Slf4j;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.context.annotation.Primary;
import org.springframework.http.HttpStatus;
import org.springframework.stereotype.Service;

@Slf4j
@Service
@Primary
public class SessionManager implements TaskSessionTrigger {

    private final AgentSessionMongoRepository sessionRepository;
    private final AgentMessageMongoRepository messageRepository;
    private final TaskMongoRepository taskRepository;
    private final RepositoryService repositoryService;
    private final SettingsService settingsService;
    private final GitWorktreeService gitWorktreeService;
    private final EventService eventService;
    private final AgentRegistry agentRegistry;
    private final SandboxWsTransport sandboxWsTransport;
    private final AppProperties appProperties;
    private final Executor asyncExecutor;

    private static final int LOCK_STRIPES = 256;

    private final ConcurrentHashMap<String, ActiveSessionRuntime> activeRuntimes = new ConcurrentHashMap<>();
    private final ReentrantLock[] sessionLocks = createLockStripes();

    @Autowired
    public SessionManager(
            final AgentSessionMongoRepository sessionRepository,
            final AgentMessageMongoRepository messageRepository,
            final TaskMongoRepository taskRepository,
            final RepositoryService repositoryService,
            final SettingsService settingsService,
            final GitWorktreeService gitWorktreeService,
            final EventService eventService,
            final AgentRegistry agentRegistry,
            final SandboxWsTransport sandboxWsTransport,
            final AppProperties appProperties
    ) {
        this(
                sessionRepository,
                messageRepository,
                taskRepository,
                repositoryService,
                settingsService,
                gitWorktreeService,
                eventService,
                agentRegistry,
                sandboxWsTransport,
                appProperties,
                task -> Thread.ofVirtual().name("session-worker").start(task)
        );
    }

    SessionManager(
            final AgentSessionMongoRepository sessionRepository,
            final AgentMessageMongoRepository messageRepository,
            final TaskMongoRepository taskRepository,
            final RepositoryService repositoryService,
            final SettingsService settingsService,
            final GitWorktreeService gitWorktreeService,
            final EventService eventService,
            final AgentRegistry agentRegistry,
            final SandboxWsTransport sandboxWsTransport,
            final AppProperties appProperties,
            final Executor asyncExecutor
    ) {
        this.sessionRepository = sessionRepository;
        this.messageRepository = messageRepository;
        this.taskRepository = taskRepository;
        this.repositoryService = repositoryService;
        this.settingsService = settingsService;
        this.gitWorktreeService = gitWorktreeService;
        this.eventService = eventService;
        this.agentRegistry = agentRegistry;
        this.sandboxWsTransport = sandboxWsTransport;
        this.appProperties = appProperties;
        this.asyncExecutor = asyncExecutor;
    }

    @Override
    public Optional<String> onTaskMovedToInProgress(final TaskDocument task, final Boolean startSession) {
        final WorkspaceSettingsDocument settings = settingsService.ensureDefaultSettings();
        final boolean shouldStart = Boolean.TRUE.equals(startSession)
                || (startSession == null && settings.isAutoStartOnInProgress());
        if (!shouldStart) {
            log.info(
                    "Skipping session start for task {} (startSession={}, autoStartOnInProgress={})",
                    task.getTaskKey(),
                    startSession,
                    settings.isAutoStartOnInProgress()
            );
            return Optional.empty();
        }
        final SessionDetailResponse started = startSessionForTask(task, null);
        return Optional.of(started.id());
    }

    @Override
    public void onTaskLeftInProgress(final TaskDocument task, final SessionAction sessionAction) {
        if (sessionAction == SessionAction.STOP
                && task.getActiveSessionId() != null
                && !task.getActiveSessionId().isBlank()) {
            log.info("Stopping active session {} because task {} left IN_PROGRESS",
                    task.getActiveSessionId(), task.getTaskKey());
            cancelSession(task.getActiveSessionId());
        }
    }

    @Override
    public Optional<ActiveSessionSummary> findActiveSessionSummary(final String sessionId) {
        if (sessionId == null || sessionId.isBlank()) {
            return Optional.empty();
        }
        return sessionRepository.findById(sessionId)
                .map(doc -> new ActiveSessionSummary(
                        doc.getId(),
                        doc.getStatus().name(),
                        doc.getProvider(),
                        doc.getLastActivityAt(),
                        needsAttention(doc.getStatus())
                ));
    }

    public List<SessionSummaryResponse> listTaskSessions(final String taskId) {
        requireTask(taskId);
        return sessionRepository.findByTaskIdOrderByStartedAtDesc(taskId).stream()
                .map(SessionSummaryResponse::from)
                .toList();
    }

    public SessionDetailResponse createAndStartSession(final String taskId, final CreateSessionRequest request) {
        final TaskDocument task = requireTask(taskId);
        return startSessionForTask(task, request);
    }

    public SessionDetailResponse getSessionDetail(final String sessionId) {
        final AgentSessionDocument session = requireSession(sessionId);
        final List<AgentMessageDocument> messages = messageRepository.findBySessionIdOrderByCreatedAtAsc(sessionId);
        return SessionDetailResponse.from(session, messages);
    }

    public MessageResponse sendMessage(final String sessionId, final String content) {
        if (content == null || content.isBlank()) {
            throw new WorkspaceException("INVALID_MESSAGE", "Message content must not be blank");
        }
        final String trimmed = content.trim();
        final AgentSessionDocument session = requireSession(sessionId);
        if (!SessionStateMachine.canAcceptMessages(session.getStatus())) {
            throw new SessionException(
                    "SESSION_NOT_READY",
                    "Session cannot accept messages in status " + session.getStatus(),
                    HttpStatus.CONFLICT
            );
        }

        final ActiveSessionRuntime runtime = activeRuntimes.get(sessionId);
        if (runtime == null) {
            throw new SessionException(
                    "SESSION_DISCONNECTED",
                    "Session has no active agent connection; resume or start a new session",
                    HttpStatus.CONFLICT
            );
        }

        final Instant now = Instant.now();
        final AgentMessageDocument message = new AgentMessageDocument();
        message.setId(UUID.randomUUID().toString());
        message.setSessionId(sessionId);
        message.setRole(MessageRole.USER);
        message.setContent(trimmed);
        message.setDeliveryStatus(DeliveryStatus.PENDING);
        message.setCreatedAt(now);
        final AgentMessageDocument savedPending = messageRepository.save(message);

        try {
            runtime.client().sendMessage(runtime.handle(), trimmed);
            savedPending.setDeliveryStatus(DeliveryStatus.SENT);
            final AgentMessageDocument savedSent = messageRepository.save(savedPending);

            updateLastActivity(sessionId, Instant.now());
            eventService.recordAndPublish(
                    session.getWorkspaceId(),
                    session.getTaskId(),
                    sessionId,
                    EventType.USER_MESSAGE,
                    Map.of(
                            "messageId", savedSent.getId(),
                            "text", trimmed,
                            "deliveryStatus", DeliveryStatus.SENT.name()
                    ),
                    null
            );
            return MessageResponse.from(savedSent);
        } catch (final Exception ex) {
            savedPending.setDeliveryStatus(DeliveryStatus.FAILED);
            messageRepository.save(savedPending);
            log.error("Failed to deliver user message to session {}", sessionId, ex);
            throw new SessionException(
                    "MESSAGE_DELIVERY_FAILED",
                    "Failed to send message to agent: " + ex.getMessage(),
                    HttpStatus.BAD_GATEWAY,
                    ex
            );
        }
    }

    public SessionDetailResponse resolvePermission(final String sessionId, final ResolvePermissionRequest request) {
        final ReentrantLock lock = lockFor(sessionId);
        lock.lock();
        try {
            final AgentSessionDocument session = requireSession(sessionId);
            final ActiveSessionRuntime runtime = activeRuntimes.get(sessionId);
            if (runtime == null) {
                throw new SessionException(
                        "SESSION_DISCONNECTED",
                        "Session has no active agent connection",
                        HttpStatus.CONFLICT
                );
            }

            final PermissionRecord record = session.getPermissions().stream()
                    .filter(p -> request.requestId().equals(p.getRequestId()))
                    .findFirst()
                    .orElseThrow(() -> new ResourceNotFoundException("PermissionRequest", request.requestId()));

            if (!record.isPending()) {
                throw new SessionException(
                        "PERMISSION_ALREADY_RESOLVED",
                        "Permission request " + request.requestId() + " was already resolved",
                        HttpStatus.CONFLICT
                );
            }

            final PermissionResponse response = new PermissionResponse(
                    request.requestId(),
                    request.decision(),
                    request.optionId(),
                    request.note()
            );
            runtime.client().respondToPermission(runtime.handle(), response);

            final Instant now = Instant.now();
            record.setDecision(request.decision());
            record.setSelectedOptionId(request.optionId());
            record.setNote(request.note());
            record.setStatus(response.isAllowed() ? "APPROVED" : "DENIED");
            record.setResolvedAt(now);
            session.setLastActivityAt(now);

            final boolean hasMorePending = session.getPermissions().stream().anyMatch(PermissionRecord::isPending);
            final SessionStatus previousStatus = session.getStatus();
            if (!hasMorePending && previousStatus == SessionStatus.WAITING_FOR_INPUT) {
                SessionStateMachine.assertTransition(previousStatus, SessionStatus.RUNNING);
                session.setStatus(SessionStatus.RUNNING);
            }
            final AgentSessionDocument saved = sessionRepository.save(session);

            final Map<String, Object> permPayload = new LinkedHashMap<>();
            permPayload.put("requestId", record.getRequestId());
            permPayload.put("decision", record.getDecision());
            permPayload.put("status", record.getStatus());
            if (record.getSelectedOptionId() != null) {
                permPayload.put("optionId", record.getSelectedOptionId());
            }
            eventService.recordAndPublish(
                    saved.getWorkspaceId(),
                    saved.getTaskId(),
                    sessionId,
                    EventType.PERMISSION_RESOLVED,
                    permPayload,
                    null
            );

            if (saved.getStatus() != previousStatus) {
                emitStatusChanged(saved, previousStatus);
            }

            final List<AgentMessageDocument> messages = messageRepository.findBySessionIdOrderByCreatedAtAsc(sessionId);
            return SessionDetailResponse.from(saved, messages);
        } finally {
            lock.unlock();
        }
    }

    public SessionDetailResponse cancelSession(final String sessionId) {
        final ActiveSessionRuntime runtimeToStop;
        final String provider;
        final ReentrantLock lock = lockFor(sessionId);
        lock.lock();
        try {
            final AgentSessionDocument session = requireSession(sessionId);
            if (SessionStateMachine.isTerminal(session.getStatus())) {
                final List<AgentMessageDocument> messages =
                        messageRepository.findBySessionIdOrderByCreatedAtAsc(sessionId);
                return SessionDetailResponse.from(session, messages);
            }

            final SessionStatus previous = session.getStatus();
            if (previous != SessionStatus.STOPPING) {
                SessionStateMachine.assertTransition(previous, SessionStatus.STOPPING);
                session.setStatus(SessionStatus.STOPPING);
                session.setLastActivityAt(Instant.now());
                sessionRepository.save(session);
                emitStatusChanged(session, previous);
            }
            provider = session.getProvider();
            runtimeToStop = activeRuntimes.remove(sessionId);
        } finally {
            lock.unlock();
        }

        if (runtimeToStop != null) {
            try {
                runtimeToStop.client().cancel(runtimeToStop.handle());
            } catch (final Exception ex) {
                log.warn("Adapter cancel failed for session {}: {}", sessionId, ex.getMessage());
            }
            try {
                runtimeToStop.client().close(runtimeToStop.handle());
            } catch (final Exception ex) {
                log.warn("Adapter close failed for session {}: {}", sessionId, ex.getMessage());
            }
        }

        if (!MockAgentAdapter.PROVIDER.equalsIgnoreCase(provider)) {
            sandboxWsTransport.terminateProcess(sessionId);
        }

        lock.lock();
        try {
            final AgentSessionDocument session = requireSession(sessionId);
            if (!SessionStateMachine.isTerminal(session.getStatus())) {
                final SessionStatus previous = session.getStatus();
                SessionStateMachine.assertTransition(previous, SessionStatus.STOPPED);
                final Instant now = Instant.now();
                session.setStatus(SessionStatus.STOPPED);
                session.setEndedAt(now);
                session.setLastActivityAt(now);
                sessionRepository.save(session);
                emitStatusChanged(session, previous);
            }
            final List<AgentMessageDocument> messages = messageRepository.findBySessionIdOrderByCreatedAtAsc(sessionId);
            return SessionDetailResponse.from(session, messages);
        } finally {
            lock.unlock();
        }
    }

    public SessionDetailResponse resumeSession(final String sessionId) {
        final AgentSessionDocument session;
        final CodingAgentClient client;
        final TaskDocument task;
        final ReentrantLock lock = lockFor(sessionId);
        lock.lock();
        try {
            session = requireSession(sessionId);
            if (session.getCapabilities() == null || !session.getCapabilities().supportsResume()) {
                throw new UnsupportedOperationException("Agent does not support resume");
            }
            if (session.getStatus() != SessionStatus.DISCONNECTED) {
                throw new SessionException(
                        "SESSION_NOT_RESUMABLE",
                        "Only DISCONNECTED sessions can be resumed (current status: " + session.getStatus() + ")",
                        HttpStatus.CONFLICT
                );
            }
            if (session.getExternalSessionId() == null || session.getExternalSessionId().isBlank()) {
                throw new SessionException(
                        "MISSING_EXTERNAL_SESSION_ID",
                        "Session does not have an externalSessionId to resume",
                        HttpStatus.CONFLICT
                );
            }

            client = agentRegistry.getRequired(session.getProvider());
            task = requireTask(session.getTaskId());

            final SessionStatus previous = session.getStatus();
            SessionStateMachine.assertTransition(previous, SessionStatus.STARTING);
            session.setStatus(SessionStatus.STARTING);
            session.setErrorCode(null);
            session.setErrorMessage(null);
            session.setLastActivityAt(Instant.now());
            sessionRepository.save(session);
            emitStatusChanged(session, previous);
        } finally {
            lock.unlock();
        }

        final AgentSessionConfig config = new AgentSessionConfig(
                session.getId(),
                task.getId(),
                task.getTaskKey(),
                task.getTitle(),
                task.getDescription(),
                session.getWorkspacePath(),
                session.getBranchName(),
                null,
                settingsService.resolveSecretEnvMap()
        );

        try {
            final AgentEventListener listener = createEventListener(session.getId());
            final AgentSessionHandle handle = client.resumeSession(config, session.getExternalSessionId(), listener);
            activeRuntimes.put(session.getId(), new ActiveSessionRuntime(handle, client));

            lock.lock();
            try {
                final AgentSessionDocument updated = requireSession(sessionId);
                final SessionStatus previous = updated.getStatus();
                SessionStateMachine.assertTransition(previous, SessionStatus.RUNNING);
                updated.setStatus(SessionStatus.RUNNING);
                updated.setProcessId(handle.processId());
                updated.setCapabilities(handle.capabilities());
                updated.setLastActivityAt(Instant.now());
                sessionRepository.save(updated);

                eventService.recordAndPublish(
                        updated.getWorkspaceId(),
                        updated.getTaskId(),
                        sessionId,
                        EventType.SESSION_STARTED,
                        Map.of(
                                "provider", updated.getProvider(),
                                "externalSessionId", handle.externalSessionId(),
                                "resumed", true
                        ),
                        null
                );
                emitStatusChanged(updated, previous);

                final List<AgentMessageDocument> messages =
                        messageRepository.findBySessionIdOrderByCreatedAtAsc(sessionId);
                return SessionDetailResponse.from(updated, messages);
            } finally {
                lock.unlock();
            }
        } catch (final UnsupportedOperationException ex) {
            markFailed(sessionId, "UNSUPPORTED_CAPABILITY", ex.getMessage());
            throw ex;
        } catch (final Exception ex) {
            markFailed(sessionId, "SESSION_RESUME_FAILED", ex.getMessage());
            throw new SessionException(
                    "SESSION_RESUME_FAILED",
                    "Failed to resume session: " + ex.getMessage(),
                    HttpStatus.BAD_GATEWAY,
                    ex
            );
        }
    }

    public List<EventEnvelope> getSessionEvents(final String sessionId, final long afterSequence, final int limit) {
        requireSession(sessionId);
        return eventService.findEventsAfter(sessionId, afterSequence, limit);
    }

    public List<ChangedFile> getChangedFiles(final String sessionId) {
        final AgentSessionDocument session = requireSessionWithWorkspace(sessionId);
        return gitWorktreeService.getChangedFiles(session.getWorkspacePath());
    }

    public GitDiffResult getDiff(final String sessionId, final String filePath) {
        final AgentSessionDocument session = requireSessionWithWorkspace(sessionId);
        return gitWorktreeService.getDiff(session.getWorkspacePath(), filePath);
    }

    public GitStatusInfo getGitInfo(final String sessionId) {
        final AgentSessionDocument session = requireSessionWithWorkspace(sessionId);
        return gitWorktreeService.getGitInfo(session.getWorkspacePath());
    }

    private SessionDetailResponse startSessionForTask(final TaskDocument task, final CreateSessionRequest request) {
        final WorkspaceSettingsDocument settings = settingsService.ensureDefaultSettings();
        final long activeCount = sessionRepository.countByStatusIn(SessionStateMachine.ACTIVE_STATUSES);
        if (activeCount >= settings.getMaxConcurrentSessions()) {
            throw new SessionException(
                    "MAX_CONCURRENT_SESSIONS",
                    "Maximum concurrent sessions limit reached (" + settings.getMaxConcurrentSessions() + ")",
                    HttpStatus.CONFLICT
            );
        }

        final String provider = resolveProvider(request, settings);
        final CodingAgentClient client = agentRegistry.getRequired(provider);

        final Instant now = Instant.now();
        final String sessionId = UUID.randomUUID().toString();
        final AgentSessionDocument session = new AgentSessionDocument();
        session.setId(sessionId);
        session.setTaskId(task.getId());
        session.setTaskKey(task.getTaskKey());
        session.setWorkspaceId(task.getBoardId() != null ? task.getBoardId() : TaskDocument.DEFAULT_BOARD_ID);
        session.setProvider(client.providerName());
        session.setStatus(SessionStatus.CREATED);
        session.setCapabilities(client.getCapabilities());
        session.setStartedAt(now);
        session.setLastActivityAt(now);
        sessionRepository.save(session);

        // Transition CREATED -> STARTING
        SessionStateMachine.assertTransition(session.getStatus(), SessionStatus.STARTING);
        session.setStatus(SessionStatus.STARTING);
        sessionRepository.save(session);

        // Link active session to task
        task.setActiveSessionId(sessionId);
        task.setUpdatedAt(Instant.now());
        taskRepository.save(task);

        emitStatusChanged(session, SessionStatus.CREATED);

        // Resolve repository and create Git worktree synchronously before starting agent
        final String repositoryId = (task.getRepositoryId() != null && !task.getRepositoryId().isBlank())
                ? task.getRepositoryId()
                : settings.getDefaultRepositoryId();
        if (repositoryId == null || repositoryId.isBlank()) {
            markFailed(sessionId, "REPOSITORY_NOT_CONFIGURED",
                    "No repository is assigned to task " + task.getTaskKey() + " or default workspace settings");
            throw new WorkspaceException(
                    "REPOSITORY_NOT_CONFIGURED",
                    "Configure a repository on the task or workspace settings before starting a session"
            );
        }

        final WorktreeInfo worktreeInfo;
        try {
            final RepositoryDocument repo = repositoryService.findByIdOrThrow(repositoryId);
            worktreeInfo = gitWorktreeService.createWorktree(repo, task.getTaskKey(), sessionId);
        } catch (final Exception ex) {
            markFailed(sessionId, "WORKTREE_CREATE_FAILED", ex.getMessage());
            throw ex;
        }

        session.setWorkspacePath(worktreeInfo.worktreePath());
        session.setBranchName(worktreeInfo.branchName());
        session.setLastActivityAt(Instant.now());
        sessionRepository.save(session);

        final String initialPrompt = buildInitialPrompt(task, worktreeInfo.branchName(), request);
        final AgentSessionConfig config = new AgentSessionConfig(
                sessionId,
                task.getId(),
                task.getTaskKey(),
                task.getTitle(),
                task.getDescription(),
                worktreeInfo.worktreePath(),
                worktreeInfo.branchName(),
                initialPrompt,
                settingsService.resolveSecretEnvMap()
        );

        asyncExecutor.execute(() -> launchAgentAsync(sessionId, client, config));

        return SessionDetailResponse.from(session, List.of());
    }

    private void launchAgentAsync(
            final String sessionId,
            final CodingAgentClient client,
            final AgentSessionConfig config
    ) {
        try {
            final AgentEventListener listener = createEventListener(sessionId);
            final AgentSessionHandle handle = client.startSession(config, listener);

            final ReentrantLock lock = lockFor(sessionId);
            lock.lock();
            try {
                final AgentSessionDocument session = sessionRepository.findById(sessionId).orElse(null);
                if (session == null || SessionStateMachine.isTerminal(session.getStatus())
                        || session.getStatus() == SessionStatus.STOPPING) {
                    // Session was cancelled while starting
                    try {
                        client.cancel(handle);
                        client.close(handle);
                    } catch (final Exception ignored) {
                        // best effort
                    }
                    return;
                }

                activeRuntimes.put(sessionId, new ActiveSessionRuntime(handle, client));
                final SessionStatus previous = session.getStatus();
                SessionStateMachine.assertTransition(previous, SessionStatus.RUNNING);
                session.setStatus(SessionStatus.RUNNING);
                session.setExternalSessionId(handle.externalSessionId());
                session.setProcessId(handle.processId());
                session.setCapabilities(handle.capabilities());
                session.setLastActivityAt(Instant.now());
                sessionRepository.save(session);

                final Map<String, Object> startedPayload = new LinkedHashMap<>();
                startedPayload.put("provider", session.getProvider());
                startedPayload.put("externalSessionId", handle.externalSessionId());
                startedPayload.put("branchName", session.getBranchName());
                startedPayload.put("workspacePath", session.getWorkspacePath());
                if (handle.processId() != null) {
                    startedPayload.put("processId", handle.processId());
                }
                eventService.recordAndPublish(
                        session.getWorkspaceId(),
                        session.getTaskId(),
                        sessionId,
                        EventType.SESSION_STARTED,
                        startedPayload,
                        null
                );
                emitStatusChanged(session, previous);
            } finally {
                lock.unlock();
            }
        } catch (final Exception ex) {
            log.error("Failed to start agent for session {}", sessionId, ex);
            markFailed(sessionId, "AGENT_START_FAILED", ex.getMessage());
        }
    }

    private AgentEventListener createEventListener(final String sessionId) {
        return new AgentEventListener() {
            @Override
            public void onEvent(
                    final EventType eventType,
                    final Map<String, Object> payload,
                    final Object rawPayload
            ) {
                final AgentSessionDocument session = sessionRepository.findById(sessionId).orElse(null);
                if (session == null) {
                    return;
                }
                updateLastActivity(sessionId, Instant.now());

                if (eventType == EventType.AGENT_MESSAGE && payload != null) {
                    persistAgentMessageChunk(sessionId, payload);
                }

                eventService.recordAndPublish(
                        session.getWorkspaceId(),
                        session.getTaskId(),
                        sessionId,
                        eventType,
                        payload,
                        rawPayload
                );
            }

            @Override
            public void onPermissionRequest(final PermissionRequest request) {
                final ReentrantLock lock = lockFor(sessionId);
                lock.lock();
                try {
                    final AgentSessionDocument session = sessionRepository.findById(sessionId).orElse(null);
                    if (session == null || SessionStateMachine.isTerminal(session.getStatus())) {
                        return;
                    }
                    final Instant now = Instant.now();
                    final PermissionRecord record = new PermissionRecord();
                    record.setRequestId(request.requestId());
                    record.setTitle(request.title());
                    record.setDescription(request.description());
                    record.setToolName(request.toolName());
                    record.setOptions(new ArrayList<>(request.options()));
                    record.setStatus("PENDING");
                    record.setRequestedAt(now);

                    session.getPermissions().add(record);
                    session.setLastActivityAt(now);

                    final SessionStatus previous = session.getStatus();
                    if (SessionStateMachine.canTransition(previous, SessionStatus.WAITING_FOR_INPUT)) {
                        session.setStatus(SessionStatus.WAITING_FOR_INPUT);
                    }
                    sessionRepository.save(session);

                    final Map<String, Object> payload = new LinkedHashMap<>();
                    payload.put("requestId", request.requestId());
                    payload.put("title", request.title());
                    payload.put("description", request.description());
                    payload.put("toolName", request.toolName());
                    payload.put("options", request.options());

                    eventService.recordAndPublish(
                            session.getWorkspaceId(),
                            session.getTaskId(),
                            sessionId,
                            EventType.PERMISSION_REQUESTED,
                            payload,
                            request.rawParams()
                    );
                    if (session.getStatus() != previous) {
                        emitStatusChanged(session, previous);
                    }
                } finally {
                    lock.unlock();
                }
            }

            @Override
            public void onTerminalOutput(final String stream, final String line) {
                final AgentSessionDocument session = sessionRepository.findById(sessionId).orElse(null);
                if (session == null) {
                    return;
                }
                eventService.recordAndPublish(
                        session.getWorkspaceId(),
                        session.getTaskId(),
                        sessionId,
                        EventType.COMMAND_OUTPUT,
                        Map.of(
                                "stream", stream != null ? stream : "stdout",
                                "line", line != null ? line : ""
                        ),
                        null
                );
            }

            @Override
            public void onProcessExit(final Integer exitCode, final String signal) {
                activeRuntimes.remove(sessionId);
                final ReentrantLock lock = lockFor(sessionId);
                lock.lock();
                try {
                    final AgentSessionDocument session = sessionRepository.findById(sessionId).orElse(null);
                    if (session == null || SessionStateMachine.isTerminal(session.getStatus())) {
                        return;
                    }
                    final SessionStatus previous = session.getStatus();
                    final Instant now = Instant.now();
                    session.setLastActivityAt(now);

                    if (previous == SessionStatus.STOPPING) {
                        session.setStatus(SessionStatus.STOPPED);
                        session.setEndedAt(now);
                        sessionRepository.save(session);
                        emitStatusChanged(session, previous);
                        return;
                    }

                    if (exitCode != null && exitCode == 0) {
                        session.setStatus(SessionStatus.COMPLETED);
                        session.setEndedAt(now);
                        sessionRepository.save(session);
                        eventService.recordAndPublish(
                                session.getWorkspaceId(),
                                session.getTaskId(),
                                sessionId,
                                EventType.SESSION_COMPLETED,
                                Map.of("exitCode", 0),
                                null
                        );
                        emitStatusChanged(session, previous);
                        return;
                    }

                    final boolean canResume = session.getCapabilities() != null
                            && session.getCapabilities().supportsResume()
                            && session.getExternalSessionId() != null;
                    if (canResume) {
                        session.setStatus(SessionStatus.DISCONNECTED);
                        sessionRepository.save(session);
                        final Map<String, Object> payload = new LinkedHashMap<>();
                        if (exitCode != null) {
                            payload.put("exitCode", exitCode);
                        }
                        if (signal != null) {
                            payload.put("signal", signal);
                        }
                        eventService.recordAndPublish(
                                session.getWorkspaceId(),
                                session.getTaskId(),
                                sessionId,
                                EventType.SESSION_DISCONNECTED,
                                payload,
                                null
                        );
                        emitStatusChanged(session, previous);
                    } else {
                        session.setStatus(SessionStatus.FAILED);
                        session.setEndedAt(now);
                        session.setErrorCode("PROCESS_EXITED");
                        session.setErrorMessage("Agent process exited unexpectedly (code=" + exitCode + ", signal=" + signal + ")");
                        sessionRepository.save(session);
                        eventService.recordAndPublish(
                                session.getWorkspaceId(),
                                session.getTaskId(),
                                sessionId,
                                EventType.SESSION_FAILED,
                                Map.of("errorCode", "PROCESS_EXITED", "errorMessage", session.getErrorMessage()),
                                null
                        );
                        emitStatusChanged(session, previous);
                    }
                } finally {
                    lock.unlock();
                }
            }

            @Override
            public void onError(final String errorCode, final String message, final Throwable cause) {
                log.warn("Agent error for session {} [{}]: {}", sessionId, errorCode, message);
                final AgentSessionDocument session = sessionRepository.findById(sessionId).orElse(null);
                if (session == null) {
                    return;
                }
                eventService.recordAndPublish(
                        session.getWorkspaceId(),
                        session.getTaskId(),
                        sessionId,
                        EventType.AGENT_THOUGHT_OR_PROGRESS,
                        Map.of(
                                "kind", "error",
                                "errorCode", errorCode != null ? errorCode : "AGENT_ERROR",
                                "message", message != null ? message : "Unknown agent error"
                        ),
                        null
                );
            }
        };
    }

    private void persistAgentMessageChunk(final String sessionId, final Map<String, Object> payload) {
        final Object textObj = payload.get("text");
        if (textObj == null) {
            return;
        }
        final String text = String.valueOf(textObj);
        if (text.isEmpty()) {
            return;
        }
        final Object messageIdObj = payload.get("messageId");
        final String externalMessageId = (messageIdObj != null && !String.valueOf(messageIdObj).isBlank())
                ? String.valueOf(messageIdObj)
                : null;

        final ReentrantLock lock = lockFor(sessionId);
        lock.lock();
        try {
            if (externalMessageId != null) {
                final Optional<AgentMessageDocument> existing =
                        messageRepository.findBySessionIdAndExternalMessageId(sessionId, externalMessageId);
                if (existing.isPresent()) {
                    final AgentMessageDocument doc = existing.get();
                    doc.setContent(doc.getContent() + text);
                    messageRepository.save(doc);
                    return;
                }
            }

            final AgentMessageDocument doc = new AgentMessageDocument();
            doc.setId(UUID.randomUUID().toString());
            doc.setSessionId(sessionId);
            doc.setExternalMessageId(externalMessageId);
            doc.setRole(MessageRole.AGENT);
            doc.setContent(text);
            doc.setDeliveryStatus(DeliveryStatus.SENT);
            doc.setCreatedAt(Instant.now());
            messageRepository.save(doc);
        } finally {
            lock.unlock();
        }
    }

    private void markFailed(final String sessionId, final String errorCode, final String errorMessage) {
        activeRuntimes.remove(sessionId);
        final ReentrantLock lock = lockFor(sessionId);
        lock.lock();
        try {
            final AgentSessionDocument session = sessionRepository.findById(sessionId).orElse(null);
            if (session == null || SessionStateMachine.isTerminal(session.getStatus())) {
                return;
            }
            final SessionStatus previous = session.getStatus();
            final Instant now = Instant.now();
            session.setStatus(SessionStatus.FAILED);
            session.setEndedAt(now);
            session.setLastActivityAt(now);
            session.setErrorCode(errorCode);
            session.setErrorMessage(errorMessage != null ? errorMessage : "Session failed");
            sessionRepository.save(session);

            eventService.recordAndPublish(
                    session.getWorkspaceId(),
                    session.getTaskId(),
                    sessionId,
                    EventType.SESSION_FAILED,
                    Map.of(
                            "errorCode", errorCode,
                            "errorMessage", session.getErrorMessage()
                    ),
                    null
            );
            emitStatusChanged(session, previous);
        } finally {
            lock.unlock();
        }
    }

    private void emitStatusChanged(final AgentSessionDocument session, final SessionStatus previousStatus) {
        eventService.recordAndPublish(
                session.getWorkspaceId(),
                session.getTaskId(),
                session.getId(),
                EventType.SESSION_STATUS_CHANGED,
                Map.of(
                        "previousStatus", previousStatus.name(),
                        "status", session.getStatus().name()
                ),
                null
        );
    }

    private void updateLastActivity(final String sessionId, final Instant now) {
        final ReentrantLock lock = lockFor(sessionId);
        lock.lock();
        try {
            sessionRepository.findById(sessionId).ifPresent(doc -> {
                doc.setLastActivityAt(now);
                sessionRepository.save(doc);
            });
        } finally {
            lock.unlock();
        }
    }

    private String resolveProvider(final CreateSessionRequest request, final WorkspaceSettingsDocument settings) {
        if (request != null && request.provider() != null && !request.provider().isBlank()) {
            return request.provider().trim();
        }
        if (settings.getDefaultProvider() != null && !settings.getDefaultProvider().isBlank()) {
            return settings.getDefaultProvider().trim();
        }
        return appProperties.agent().provider();
    }

    private String buildInitialPrompt(
            final TaskDocument task,
            final String branchName,
            final CreateSessionRequest request
    ) {
        if (request != null && request.initialPrompt() != null && !request.initialPrompt().isBlank()) {
            return request.initialPrompt().trim();
        }
        final StringBuilder sb = new StringBuilder();
        sb.append("Task: ").append(task.getTaskKey()).append(" — ").append(task.getTitle()).append('\n');
        sb.append("Branch: ").append(branchName).append('\n');
        if (task.getDescription() != null && !task.getDescription().isBlank()) {
            sb.append("\nRequirements:\n").append(task.getDescription().trim()).append('\n');
        }
        return sb.toString();
    }

    private boolean needsAttention(final SessionStatus status) {
        return status == SessionStatus.WAITING_FOR_INPUT
                || status == SessionStatus.FAILED
                || status == SessionStatus.DISCONNECTED;
    }

    private TaskDocument requireTask(final String taskId) {
        return taskRepository.findById(taskId)
                .orElseThrow(() -> new ResourceNotFoundException("Task", taskId));
    }

    private AgentSessionDocument requireSession(final String sessionId) {
        return sessionRepository.findById(sessionId)
                .orElseThrow(() -> new ResourceNotFoundException("Session", sessionId));
    }

    private AgentSessionDocument requireSessionWithWorkspace(final String sessionId) {
        final AgentSessionDocument session = requireSession(sessionId);
        if (session.getWorkspacePath() == null || session.getWorkspacePath().isBlank()) {
            throw new WorkspaceException("WORKSPACE_NOT_READY", "Session does not have a prepared Git worktree");
        }
        return session;
    }

    private static ReentrantLock[] createLockStripes() {
        final ReentrantLock[] locks = new ReentrantLock[LOCK_STRIPES];
        for (int i = 0; i < LOCK_STRIPES; i++) {
            locks[i] = new ReentrantLock();
        }
        return locks;
    }

    private ReentrantLock lockFor(final String sessionId) {
        return sessionLocks[Math.floorMod(sessionId.hashCode(), LOCK_STRIPES)];
    }

    private record ActiveSessionRuntime(
            AgentSessionHandle handle,
            CodingAgentClient client
    ) {
    }
}
