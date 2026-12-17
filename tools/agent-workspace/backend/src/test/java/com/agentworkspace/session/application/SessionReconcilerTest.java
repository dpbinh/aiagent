package com.agentworkspace.session.application;

import static org.assertj.core.api.Assertions.assertThat;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.anyCollection;
import static org.mockito.ArgumentMatchers.eq;
import static org.mockito.ArgumentMatchers.isNull;
import static org.mockito.Mockito.doThrow;
import static org.mockito.Mockito.inOrder;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.never;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;

import com.agentworkspace.agent.acp.SandboxProcessInfo;
import com.agentworkspace.agent.acp.SandboxWsTransport;
import com.agentworkspace.agent.domain.AgentCapabilities;
import com.agentworkspace.event.application.EventService;
import com.agentworkspace.event.domain.EventType;
import com.agentworkspace.session.domain.AgentSessionDocument;
import com.agentworkspace.session.domain.SessionStatus;
import com.agentworkspace.session.infrastructure.AgentSessionMongoRepository;
import java.util.List;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.mockito.InOrder;

class SessionReconcilerTest {

    private AgentSessionMongoRepository sessionRepository;
    private SandboxWsTransport sandboxWsTransport;
    private EventService eventService;
    private SessionReconciler reconciler;

    @BeforeEach
    void setUp() {
        sessionRepository = mock(AgentSessionMongoRepository.class);
        sandboxWsTransport = mock(SandboxWsTransport.class);
        eventService = mock(EventService.class);
        reconciler = new SessionReconciler(sessionRepository, sandboxWsTransport, eventService);
    }

    @Test
    void shouldMarkOrphanedResumableSessionAsDisconnectedAndNonResumableAsFailed() {
        final AgentSessionDocument resumable = new AgentSessionDocument();
        resumable.setId("sess-resumable");
        resumable.setTaskId("task-1");
        resumable.setWorkspaceId("default");
        resumable.setExternalSessionId("ext-1");
        resumable.setStatus(SessionStatus.RUNNING);
        resumable.setCapabilities(new AgentCapabilities(true, false, true, true, true));

        final AgentSessionDocument nonResumable = new AgentSessionDocument();
        nonResumable.setId("sess-no-resume");
        nonResumable.setTaskId("task-2");
        nonResumable.setWorkspaceId("default");
        nonResumable.setStatus(SessionStatus.RUNNING);
        nonResumable.setCapabilities(new AgentCapabilities(false, false, true, true, true));

        final AgentSessionDocument stopping = new AgentSessionDocument();
        stopping.setId("sess-stopping");
        stopping.setTaskId("task-3");
        stopping.setWorkspaceId("default");
        stopping.setStatus(SessionStatus.STOPPING);

        when(sessionRepository.findByStatusIn(anyCollection()))
                .thenReturn(List.of(resumable, nonResumable, stopping));
        when(sandboxWsTransport.listProcesses()).thenReturn(List.of());

        reconciler.reconcileOnStartup();

        assertThat(resumable.getStatus()).isEqualTo(SessionStatus.DISCONNECTED);
        assertThat(resumable.getEndedAt()).isNull();

        assertThat(nonResumable.getStatus()).isEqualTo(SessionStatus.FAILED);
        assertThat(nonResumable.getEndedAt()).isNotNull();
        assertThat(nonResumable.getErrorCode()).isEqualTo("BACKEND_RESTART_ORPHANED");

        assertThat(stopping.getStatus()).isEqualTo(SessionStatus.STOPPED);
        assertThat(stopping.getEndedAt()).isNotNull();

        verify(eventService).recordAndPublish(
                eq("default"), eq("task-1"), eq("sess-resumable"), eq(EventType.SESSION_DISCONNECTED), any(), isNull());
        verify(eventService).recordAndPublish(
                eq("default"), eq("task-2"), eq("sess-no-resume"), eq(EventType.SESSION_FAILED), any(), isNull());
    }

    @Test
    void shouldHandleSandboxUnavailableGracefullyOnBoot() {
        final AgentSessionDocument running = new AgentSessionDocument();
        running.setId("sess-1");
        running.setTaskId("task-1");
        running.setWorkspaceId("default");
        running.setStatus(SessionStatus.RUNNING);
        running.setCapabilities(AgentCapabilities.none());

        when(sessionRepository.findByStatusIn(anyCollection())).thenReturn(List.of(running));
        when(sandboxWsTransport.listProcesses()).thenThrow(new IllegalStateException("Connection refused"));

        reconciler.reconcileOnStartup();

        assertThat(running.getStatus()).isEqualTo(SessionStatus.FAILED);
        verify(sessionRepository).save(running);
    }

    @Test
    void shouldSkipSandboxQueryWhenNoInFlightSessionsExist() {
        when(sessionRepository.findByStatusIn(anyCollection())).thenReturn(List.of());

        reconciler.reconcileOnStartup();

        verify(sandboxWsTransport, never()).listProcesses();
    }

    @Test
    void shouldTerminateLiveSandboxProcessBeforeTransitioningSession() {
        final AgentSessionDocument resumable = new AgentSessionDocument();
        resumable.setId("sess-live-resumable");
        resumable.setTaskId("task-1");
        resumable.setWorkspaceId("default");
        resumable.setExternalSessionId("ext-live-1");
        resumable.setStatus(SessionStatus.RUNNING);
        resumable.setCapabilities(new AgentCapabilities(true, false, true, true, true));

        final AgentSessionDocument nonResumable = new AgentSessionDocument();
        nonResumable.setId("sess-live-non-resumable");
        nonResumable.setTaskId("task-2");
        nonResumable.setWorkspaceId("default");
        nonResumable.setStatus(SessionStatus.RUNNING);
        nonResumable.setCapabilities(new AgentCapabilities(false, false, true, true, true));

        when(sessionRepository.findByStatusIn(anyCollection()))
                .thenReturn(List.of(resumable, nonResumable));
        when(sandboxWsTransport.listProcesses()).thenReturn(List.of(
                new SandboxProcessInfo("sess-live-resumable", 1001L, "/workspaces/wt-1", "2026-01-01T00:00:00Z"),
                new SandboxProcessInfo("sess-live-non-resumable", 1002L, "/workspaces/wt-2", "2026-01-01T00:00:00Z")
        ));
        doThrow(new IllegalStateException("Sandbox busy"))
                .when(sandboxWsTransport).terminateProcess("sess-live-non-resumable");

        reconciler.reconcileOnStartup();

        final InOrder order = inOrder(sandboxWsTransport, sessionRepository);
        order.verify(sandboxWsTransport).terminateProcess("sess-live-resumable");
        order.verify(sessionRepository).save(resumable);
        order.verify(sandboxWsTransport).terminateProcess("sess-live-non-resumable");
        order.verify(sessionRepository).save(nonResumable);

        assertThat(resumable.getStatus()).isEqualTo(SessionStatus.DISCONNECTED);
        assertThat(nonResumable.getStatus()).isEqualTo(SessionStatus.FAILED);
    }
}
