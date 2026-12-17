package com.agentworkspace.session.domain;

import com.agentworkspace.common.exception.SessionException;
import java.util.EnumMap;
import java.util.EnumSet;
import java.util.Map;
import java.util.Set;
import org.springframework.http.HttpStatus;

/**
 * Strict lifecycle state machine for AgentSession (Spec §6.4).
 */
public final class SessionStateMachine {

    public static final Set<SessionStatus> ACTIVE_STATUSES = EnumSet.of(
            SessionStatus.CREATED,
            SessionStatus.STARTING,
            SessionStatus.RUNNING,
            SessionStatus.WAITING_FOR_INPUT,
            SessionStatus.STOPPING
    );

    public static final Set<SessionStatus> RECONCILABLE_STATUSES = EnumSet.of(
            SessionStatus.STARTING,
            SessionStatus.RUNNING,
            SessionStatus.WAITING_FOR_INPUT,
            SessionStatus.STOPPING
    );

    public static final Set<SessionStatus> MESSAGEABLE_STATUSES = EnumSet.of(
            SessionStatus.RUNNING,
            SessionStatus.WAITING_FOR_INPUT
    );

    private static final Map<SessionStatus, Set<SessionStatus>> ALLOWED_TRANSITIONS = new EnumMap<>(SessionStatus.class);

    static {
        ALLOWED_TRANSITIONS.put(SessionStatus.CREATED, EnumSet.of(
                SessionStatus.STARTING, SessionStatus.FAILED
        ));
        ALLOWED_TRANSITIONS.put(SessionStatus.STARTING, EnumSet.of(
                SessionStatus.RUNNING, SessionStatus.FAILED, SessionStatus.STOPPING, SessionStatus.DISCONNECTED
        ));
        ALLOWED_TRANSITIONS.put(SessionStatus.RUNNING, EnumSet.of(
                SessionStatus.WAITING_FOR_INPUT,
                SessionStatus.COMPLETED,
                SessionStatus.FAILED,
                SessionStatus.STOPPING,
                SessionStatus.DISCONNECTED
        ));
        ALLOWED_TRANSITIONS.put(SessionStatus.WAITING_FOR_INPUT, EnumSet.of(
                SessionStatus.RUNNING,
                SessionStatus.COMPLETED,
                SessionStatus.FAILED,
                SessionStatus.STOPPING,
                SessionStatus.DISCONNECTED
        ));
        ALLOWED_TRANSITIONS.put(SessionStatus.STOPPING, EnumSet.of(
                SessionStatus.STOPPED, SessionStatus.FAILED
        ));
        ALLOWED_TRANSITIONS.put(SessionStatus.DISCONNECTED, EnumSet.of(
                SessionStatus.STARTING,
                SessionStatus.RUNNING,
                SessionStatus.STOPPING,
                SessionStatus.STOPPED,
                SessionStatus.FAILED
        ));
        ALLOWED_TRANSITIONS.put(SessionStatus.COMPLETED, EnumSet.noneOf(SessionStatus.class));
        ALLOWED_TRANSITIONS.put(SessionStatus.FAILED, EnumSet.noneOf(SessionStatus.class));
        ALLOWED_TRANSITIONS.put(SessionStatus.STOPPED, EnumSet.noneOf(SessionStatus.class));
    }

    private SessionStateMachine() {
    }

    public static boolean canTransition(final SessionStatus from, final SessionStatus to) {
        if (from == null || to == null) {
            return false;
        }
        if (from == to) {
            return true;
        }
        return ALLOWED_TRANSITIONS.getOrDefault(from, EnumSet.noneOf(SessionStatus.class)).contains(to);
    }

    public static void assertTransition(final SessionStatus from, final SessionStatus to) {
        if (!canTransition(from, to)) {
            throw new SessionException(
                    "INVALID_SESSION_TRANSITION",
                    "Cannot transition session from " + from + " to " + to,
                    HttpStatus.CONFLICT
            );
        }
    }

    public static boolean isActive(final SessionStatus status) {
        return status != null && ACTIVE_STATUSES.contains(status);
    }

    public static boolean canAcceptMessages(final SessionStatus status) {
        return status != null && MESSAGEABLE_STATUSES.contains(status);
    }

    public static boolean isTerminal(final SessionStatus status) {
        return status == SessionStatus.COMPLETED
                || status == SessionStatus.FAILED
                || status == SessionStatus.STOPPED;
    }
}
