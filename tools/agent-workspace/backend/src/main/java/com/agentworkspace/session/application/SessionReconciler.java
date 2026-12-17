package com.agentworkspace.session.application;

import com.agentworkspace.agent.acp.SandboxProcessInfo;
import com.agentworkspace.agent.acp.SandboxWsTransport;
import com.agentworkspace.event.application.EventService;
import com.agentworkspace.event.domain.EventType;
import com.agentworkspace.session.domain.AgentSessionDocument;
import com.agentworkspace.session.domain.SessionStateMachine;
import com.agentworkspace.session.domain.SessionStatus;
import com.agentworkspace.session.infrastructure.AgentSessionMongoRepository;
import java.time.Instant;
import java.util.List;
import java.util.Map;
import java.util.Set;
import java.util.stream.Collectors;
import lombok.RequiredArgsConstructor;
import lombok.extern.slf4j.Slf4j;
import org.springframework.boot.context.event.ApplicationReadyEvent;
import org.springframework.context.event.EventListener;
import org.springframework.stereotype.Component;

/**
 * Reconciles in-flight sessions on backend startup against live processes in the Sandbox Bridge (Spec §9.1 & §10).
 * Never auto-spawns new sessions on boot.
 */
@Slf4j
@Component
@RequiredArgsConstructor
public class SessionReconciler {

    private final AgentSessionMongoRepository sessionRepository;
    private final SandboxWsTransport sandboxWsTransport;
    private final EventService eventService;

    @EventListener(ApplicationReadyEvent.class)
    public void reconcileOnStartup() {
        final List<AgentSessionDocument> inFlight =
                sessionRepository.findByStatusIn(SessionStateMachine.RECONCILABLE_STATUSES);
        if (inFlight.isEmpty()) {
            log.info("SessionReconciler: no in-flight sessions found on startup");
            return;
        }

        final Set<String> liveProcessSessionIds = fetchLiveProcessIds();
        log.info("SessionReconciler: reconciling {} in-flight sessions against {} live sandbox processes",
                inFlight.size(), liveProcessSessionIds.size());

        for (final AgentSessionDocument session : inFlight) {
            reconcileSession(session, liveProcessSessionIds.contains(session.getId()));
        }
    }

    private Set<String> fetchLiveProcessIds() {
        try {
            return sandboxWsTransport.listProcesses().stream()
                    .map(SandboxProcessInfo::sessionId)
                    .collect(Collectors.toSet());
        } catch (final Exception ex) {
            log.warn("SessionReconciler: failed to query Sandbox GET /processes ({}); treating all processes as gone",
                    ex.getMessage());
            return Set.of();
        }
    }

    private void reconcileSession(final AgentSessionDocument session, final boolean processStillAlive) {
        final SessionStatus previousStatus = session.getStatus();
        final Instant now = Instant.now();
        session.setLastActivityAt(now);

        if (previousStatus == SessionStatus.STOPPING && !processStillAlive) {
            session.setStatus(SessionStatus.STOPPED);
            session.setEndedAt(now);
            sessionRepository.save(session);
            emitStatusChanged(session, previousStatus);
            return;
        }

        if (processStillAlive) {
            terminateLiveProcess(session.getId());
        }

        final boolean supportsResume = session.getCapabilities() != null
                && session.getCapabilities().supportsResume()
                && session.getExternalSessionId() != null
                && !session.getExternalSessionId().isBlank();

        if (supportsResume) {
            session.setStatus(SessionStatus.DISCONNECTED);
            sessionRepository.save(session);
            eventService.recordAndPublish(
                    session.getWorkspaceId(),
                    session.getTaskId(),
                    session.getId(),
                    EventType.SESSION_DISCONNECTED,
                    Map.of(
                            "reason", processStillAlive
                                    ? "Backend restarted while agent process was running; ready to resume"
                                    : "Agent process exited while backend was offline; ready to resume",
                            "processAlive", processStillAlive
                    ),
                    null
            );
            emitStatusChanged(session, previousStatus);
        } else {
            session.setStatus(SessionStatus.FAILED);
            session.setEndedAt(now);
            session.setErrorCode("BACKEND_RESTART_ORPHANED");
            session.setErrorMessage(processStillAlive
                    ? "Backend restarted and agent does not support session resume"
                    : "Agent process terminated while backend was offline");
            sessionRepository.save(session);
            eventService.recordAndPublish(
                    session.getWorkspaceId(),
                    session.getTaskId(),
                    session.getId(),
                    EventType.SESSION_FAILED,
                    Map.of(
                            "errorCode", session.getErrorCode(),
                            "errorMessage", session.getErrorMessage(),
                            "processAlive", processStillAlive
                    ),
                    null
            );
            emitStatusChanged(session, previousStatus);
        }
    }

    private void terminateLiveProcess(final String sessionId) {
        try {
            log.info("SessionReconciler: terminating orphaned live sandbox process for session {}", sessionId);
            sandboxWsTransport.terminateProcess(sessionId);
        } catch (final RuntimeException ex) {
            log.warn("SessionReconciler: failed to terminate live sandbox process for session {}", sessionId, ex);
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
}
