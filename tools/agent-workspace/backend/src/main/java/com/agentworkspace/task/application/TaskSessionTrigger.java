package com.agentworkspace.task.application;

import com.agentworkspace.task.api.ActiveSessionSummary;
import com.agentworkspace.task.domain.SessionAction;
import com.agentworkspace.task.domain.TaskDocument;
import java.util.Optional;

/**
 * Extension point for SessionManager (Phase 04) to react to task lifecycle transitions
 * without coupling the Task domain directly to the Session infrastructure.
 */
public interface TaskSessionTrigger {

    Optional<String> onTaskMovedToInProgress(TaskDocument task, Boolean startSession);

    void onTaskLeftInProgress(TaskDocument task, SessionAction sessionAction);

    Optional<ActiveSessionSummary> findActiveSessionSummary(String sessionId);
}
