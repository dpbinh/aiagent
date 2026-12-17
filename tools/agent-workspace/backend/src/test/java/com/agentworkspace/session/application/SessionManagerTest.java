package com.agentworkspace.session.application;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.anyCollection;
import static org.mockito.ArgumentMatchers.anyString;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.never;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;

import com.agentworkspace.agent.acp.SandboxWsTransport;
import com.agentworkspace.agent.domain.AgentCapabilities;
import com.agentworkspace.agent.domain.AgentRegistry;
import com.agentworkspace.agent.domain.PermissionResponse;
import com.agentworkspace.agent.mock.MockAgentAdapter;
import com.agentworkspace.common.config.AppProperties;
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
import com.agentworkspace.session.domain.AgentMessageDocument;
import com.agentworkspace.session.domain.AgentSessionDocument;
import com.agentworkspace.session.domain.DeliveryStatus;
import com.agentworkspace.session.domain.SessionStatus;
import com.agentworkspace.session.infrastructure.AgentMessageMongoRepository;
import com.agentworkspace.session.infrastructure.AgentSessionMongoRepository;
import com.agentworkspace.settings.application.SettingsService;
import com.agentworkspace.settings.domain.WorkspaceSettingsDocument;
import com.agentworkspace.task.api.ActiveSessionSummary;
import com.agentworkspace.task.domain.SessionAction;
import com.agentworkspace.task.domain.TaskDocument;
import com.agentworkspace.task.infrastructure.TaskMongoRepository;
import com.agentworkspace.workspace.application.GitWorktreeService;
import com.agentworkspace.workspace.domain.WorktreeInfo;
import java.time.Instant;
import java.util.ArrayList;
import java.util.Collection;
import java.util.List;
import java.util.Map;
import java.util.Optional;
import java.util.UUID;
import java.util.concurrent.ConcurrentHashMap;
import java.util.concurrent.CopyOnWriteArrayList;
import java.util.concurrent.atomic.AtomicLong;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.http.HttpStatus;

class SessionManagerTest {

    private final ConcurrentHashMap<String, AgentSessionDocument> sessionStore = new ConcurrentHashMap<>();
    private final ConcurrentHashMap<String, AgentMessageDocument> messageStore = new ConcurrentHashMap<>();
    private final ConcurrentHashMap<String, TaskDocument> taskStore = new ConcurrentHashMap<>();
    private final List<EventType> emittedEvents = new CopyOnWriteArrayList<>();

    private AgentSessionMongoRepository sessionRepository;
    private AgentMessageMongoRepository messageRepository;
    private TaskMongoRepository taskRepository;
    private RepositoryService repositoryService;
    private SettingsService settingsService;
    private GitWorktreeService gitWorktreeService;
    private EventService eventService;
    private SandboxWsTransport sandboxWsTransport;
    private SessionManager sessionManager;

    private TaskDocument sampleTask;
    private RepositoryDocument sampleRepo;
    private WorkspaceSettingsDocument settings;

    @BeforeEach
    void setUp() {
        sessionStore.clear();
        messageStore.clear();
        taskStore.clear();
        emittedEvents.clear();

        sessionRepository = mock(AgentSessionMongoRepository.class);
        messageRepository = mock(AgentMessageMongoRepository.class);
        taskRepository = mock(TaskMongoRepository.class);
        repositoryService = mock(RepositoryService.class);
        settingsService = mock(SettingsService.class);
        gitWorktreeService = mock(GitWorktreeService.class);
        eventService = mock(EventService.class);
        sandboxWsTransport = mock(SandboxWsTransport.class);

        when(sessionRepository.save(any(AgentSessionDocument.class))).thenAnswer(inv -> {
            final AgentSessionDocument doc = inv.getArgument(0);
            sessionStore.put(doc.getId(), doc);
            return doc;
        });
        when(sessionRepository.findById(anyString())).thenAnswer(inv ->
                Optional.ofNullable(sessionStore.get(inv.<String>getArgument(0))));
        when(sessionRepository.countByStatusIn(anyCollection())).thenAnswer(inv -> {
            final Collection<SessionStatus> statuses = inv.getArgument(0);
            return sessionStore.values().stream().filter(s -> statuses.contains(s.getStatus())).count();
        });

        when(messageRepository.save(any(AgentMessageDocument.class))).thenAnswer(inv -> {
            final AgentMessageDocument doc = inv.getArgument(0);
            messageStore.put(doc.getId(), doc);
            return doc;
        });
        when(messageRepository.findBySessionIdOrderByCreatedAtAsc(anyString())).thenAnswer(inv -> {
            final String sid = inv.getArgument(0);
            return messageStore.values().stream()
                    .filter(m -> sid.equals(m.getSessionId()))
                    .sorted((a, b) -> a.getCreatedAt().compareTo(b.getCreatedAt()))
                    .toList();
        });
        when(messageRepository.findBySessionIdAndExternalMessageId(anyString(), anyString())).thenAnswer(inv -> {
            final String sid = inv.getArgument(0);
            final String extId = inv.getArgument(1);
            return messageStore.values().stream()
                    .filter(m -> sid.equals(m.getSessionId()) && extId.equals(m.getExternalMessageId()))
                    .findFirst();
        });

        when(taskRepository.save(any(TaskDocument.class))).thenAnswer(inv -> {
            final TaskDocument doc = inv.getArgument(0);
            taskStore.put(doc.getId(), doc);
            return doc;
        });
        when(taskRepository.findById(anyString())).thenAnswer(inv ->
                Optional.ofNullable(taskStore.get(inv.<String>getArgument(0))));

        final AtomicLong seq = new AtomicLong(0);
        when(eventService.recordAndPublish(any(), any(), any(), any(), any(), any())).thenAnswer(inv -> {
            final EventType type = inv.getArgument(3);
            emittedEvents.add(type);
            return new EventEnvelope(
                    UUID.randomUUID().toString(),
                    inv.getArgument(1),
                    inv.getArgument(2),
                    type,
                    Instant.now(),
                    seq.incrementAndGet(),
                    inv.getArgument(4)
            );
        });

        sampleRepo = new RepositoryDocument();
        sampleRepo.setId("repo-1");
        sampleRepo.setName("demo-repo");
        sampleRepo.setLocalPath("/workspaces/repos/demo-repo");
        sampleRepo.setDefaultBranch("main");
        when(repositoryService.findByIdOrThrow("repo-1")).thenReturn(sampleRepo);

        sampleTask = new TaskDocument();
        sampleTask.setId("task-1");
        sampleTask.setBoardId("default");
        sampleTask.setTaskKey("TASK-101");
        sampleTask.setTitle("Implement permission flow");
        sampleTask.setDescription("Please run build with permission check");
        sampleTask.setRepositoryId("repo-1");
        taskStore.put(sampleTask.getId(), sampleTask);

        settings = new WorkspaceSettingsDocument();
        settings.setDefaultProvider(MockAgentAdapter.PROVIDER);
        settings.setDefaultRepositoryId("repo-1");
        settings.setMaxConcurrentSessions(3);
        settings.setAutoStartOnInProgress(true);
        when(settingsService.ensureDefaultSettings()).thenReturn(settings);
        when(settingsService.resolveSecretEnvMap()).thenReturn(Map.of());

        when(gitWorktreeService.createWorktree(any(), anyString(), anyString())).thenAnswer(inv ->
                new WorktreeInfo("/workspaces/worktrees/" + inv.<String>getArgument(2), "agent/task-101-test", "main"));

        final AgentRegistry registry = new AgentRegistry(List.of(new MockAgentAdapter()));
        final AppProperties appProperties = new AppProperties(null, null, new AppProperties.AgentProperties("MOCK"), null);

        // Run launch synchronously in test executor for deterministic start assertions
        sessionManager = new SessionManager(
                sessionRepository,
                messageRepository,
                taskRepository,
                repositoryService,
                settingsService,
                gitWorktreeService,
                eventService,
                registry,
                sandboxWsTransport,
                appProperties,
                Runnable::run
        );
    }

    @Test
    void shouldExecuteFullMockLoopStartPermissionMessageAndCancel() throws Exception {
        final SessionDetailResponse created = sessionManager.createAndStartSession(
                "task-1",
                new CreateSessionRequest("MOCK", "Please request permission before running tests")
        );
        final String sessionId = created.id();

        // Wait briefly for mock agent virtual thread to emit permission request
        waitUntil(() -> {
            final SessionDetailResponse detail = sessionManager.getSessionDetail(sessionId);
            return detail.status() == SessionStatus.WAITING_FOR_INPUT && !detail.pendingPermissions().isEmpty();
        }, 3000);

        final SessionDetailResponse waiting = sessionManager.getSessionDetail(sessionId);
        assertThat(waiting.status()).isEqualTo(SessionStatus.WAITING_FOR_INPUT);
        assertThat(waiting.pendingPermissions()).hasSize(1);
        final String permRequestId = waiting.pendingPermissions().getFirst().getRequestId();

        // ActiveSessionSummary should flag needsAttention when waiting for permission
        final Optional<ActiveSessionSummary> summary = sessionManager.findActiveSessionSummary(sessionId);
        assertThat(summary).isPresent();
        assertThat(summary.get().needsAttention()).isTrue();

        // Approve permission -> transitions back to RUNNING
        final SessionDetailResponse afterPerm = sessionManager.resolvePermission(
                sessionId,
                new ResolvePermissionRequest(permRequestId, "ALLOW", "allow-once", "Looks safe")
        );
        assertThat(afterPerm.status()).isEqualTo(SessionStatus.RUNNING);
        assertThat(afterPerm.pendingPermissions()).isEmpty();
        assertThat(emittedEvents).contains(EventType.PERMISSION_REQUESTED, EventType.PERMISSION_RESOLVED);

        // Send follow-up message
        final MessageResponse msg = sessionManager.sendMessage(sessionId, "Add unit tests too");
        assertThat(msg.deliveryStatus()).isEqualTo(DeliveryStatus.SENT);
        assertThat(emittedEvents).contains(EventType.USER_MESSAGE);

        // Wait briefly for mock reply chunks
        waitUntil(() -> sessionManager.getSessionDetail(sessionId).messages().size() >= 2, 3000);

        // Cancel session -> transitions to STOPPED
        final SessionDetailResponse stopped = sessionManager.cancelSession(sessionId);
        assertThat(stopped.status()).isEqualTo(SessionStatus.STOPPED);
        assertThat(stopped.endedAt()).isNotNull();

        // Sending message to STOPPED session must fail with 409
        assertThatThrownBy(() -> sessionManager.sendMessage(sessionId, "Too late"))
                .isInstanceOf(SessionException.class)
                .satisfies(ex -> assertThat(((SessionException) ex).getStatus()).isEqualTo(HttpStatus.CONFLICT));
    }

    @Test
    void shouldFailSessionWithoutStartingAgentWhenWorktreeCreationFails() {
        when(gitWorktreeService.createWorktree(any(), anyString(), anyString()))
                .thenThrow(new WorkspaceException("GIT_ERROR", "Branch already exists"));

        assertThatThrownBy(() -> sessionManager.createAndStartSession("task-1", null))
                .isInstanceOf(WorkspaceException.class);

        assertThat(sessionStore).hasSize(1);
        final AgentSessionDocument failed = sessionStore.values().iterator().next();
        assertThat(failed.getStatus()).isEqualTo(SessionStatus.FAILED);
        assertThat(failed.getErrorCode()).isEqualTo("WORKTREE_CREATE_FAILED");
        assertThat(emittedEvents).contains(EventType.SESSION_FAILED);
        assertThat(emittedEvents).doesNotContain(EventType.SESSION_STARTED);
    }

    @Test
    void shouldRejectWhenMaxConcurrentSessionsReached() {
        settings.setMaxConcurrentSessions(1);
        final AgentSessionDocument existing = new AgentSessionDocument();
        existing.setId("existing-active");
        existing.setStatus(SessionStatus.RUNNING);
        sessionStore.put(existing.getId(), existing);

        assertThatThrownBy(() -> sessionManager.createAndStartSession("task-1", null))
                .isInstanceOf(SessionException.class)
                .satisfies(ex -> {
                    final SessionException se = (SessionException) ex;
                    assertThat(se.getStatus()).isEqualTo(HttpStatus.CONFLICT);
                    assertThat(se.getErrorCode()).isEqualTo("MAX_CONCURRENT_SESSIONS");
                });
    }

    @Test
    void shouldRejectResumeWhenCapabilityIsFalse() {
        final AgentSessionDocument disconnected = new AgentSessionDocument();
        disconnected.setId("sess-no-resume");
        disconnected.setTaskId("task-1");
        disconnected.setProvider("MOCK");
        disconnected.setExternalSessionId("ext-1");
        disconnected.setStatus(SessionStatus.DISCONNECTED);
        disconnected.setCapabilities(new AgentCapabilities(false, false, true, true, true));
        sessionStore.put(disconnected.getId(), disconnected);

        assertThatThrownBy(() -> sessionManager.resumeSession("sess-no-resume"))
                .isInstanceOf(UnsupportedOperationException.class)
                .hasMessageContaining("does not support resume");
    }

    @Test
    void shouldReactToTaskTransitionsViaTaskSessionTrigger() {
        final Optional<String> startedId = sessionManager.onTaskMovedToInProgress(sampleTask, null);
        assertThat(startedId).isPresent();
        sampleTask.setActiveSessionId(startedId.get());

        sessionManager.onTaskLeftInProgress(sampleTask, SessionAction.STOP);

        final SessionDetailResponse detail = sessionManager.getSessionDetail(startedId.get());
        assertThat(detail.status()).isEqualTo(SessionStatus.STOPPED);
        verify(sandboxWsTransport, never()).terminateProcess(anyString());
    }

    @Test
    void shouldStartSessionWhenStartSessionIsExplicitlyTrueEvenIfAutoStartDisabled() {
        settings.setAutoStartOnInProgress(false);

        final Optional<String> skipped = sessionManager.onTaskMovedToInProgress(sampleTask, null);
        assertThat(skipped).isEmpty();

        final Optional<String> explicitStart = sessionManager.onTaskMovedToInProgress(sampleTask, true);
        assertThat(explicitStart).isPresent();
    }

    @Test
    void shouldCancelDisconnectedSessionAndTransitionToStopped() {
        final AgentSessionDocument disconnected = new AgentSessionDocument();
        disconnected.setId("sess-disconnected");
        disconnected.setTaskId("task-1");
        disconnected.setWorkspaceId("default");
        disconnected.setProvider("MOCK");
        disconnected.setExternalSessionId("ext-disc-1");
        disconnected.setStatus(SessionStatus.DISCONNECTED);
        disconnected.setCapabilities(new AgentCapabilities(true, false, true, true, true));
        sessionStore.put(disconnected.getId(), disconnected);

        final SessionDetailResponse stopped = sessionManager.cancelSession("sess-disconnected");

        assertThat(stopped.status()).isEqualTo(SessionStatus.STOPPED);
        assertThat(stopped.endedAt()).isNotNull();
    }

    @Test
    void shouldTreatAllowApproveAndApprovedAsAllowedPermissionDecisions() {
        assertThat(new PermissionResponse("r1", "ALLOW", null, null).isAllowed()).isTrue();
        assertThat(new PermissionResponse("r2", "approve", null, null).isAllowed()).isTrue();
        assertThat(new PermissionResponse("r3", "APPROVED", null, null).isAllowed()).isTrue();
        assertThat(new PermissionResponse("r4", "DENY", null, null).isAllowed()).isFalse();
        assertThat(new PermissionResponse("r5", null, null, null).isAllowed()).isFalse();
    }

    private void waitUntil(final Check condition, final long timeoutMs) throws InterruptedException {
        final long deadline = System.currentTimeMillis() + timeoutMs;
        while (System.currentTimeMillis() < deadline) {
            if (condition.evaluate()) {
                return;
            }
            Thread.sleep(20);
        }
    }

    @FunctionalInterface
    private interface Check {
        boolean evaluate();
    }
}
