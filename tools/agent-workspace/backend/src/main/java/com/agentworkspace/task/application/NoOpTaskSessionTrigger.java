package com.agentworkspace.task.application;

import com.agentworkspace.task.api.ActiveSessionSummary;
import com.agentworkspace.task.domain.SessionAction;
import com.agentworkspace.task.domain.TaskDocument;
import java.util.Optional;
import lombok.extern.slf4j.Slf4j;
import org.springframework.boot.autoconfigure.condition.ConditionalOnMissingBean;
import org.springframework.stereotype.Component;

@Slf4j
@Component
@ConditionalOnMissingBean(TaskSessionTrigger.class)
public class NoOpTaskSessionTrigger implements TaskSessionTrigger {

    @Override
    public Optional<String> onTaskMovedToInProgress(final TaskDocument task, final Boolean startSession) {
        log.debug(
                "NoOpTaskSessionTrigger: task {} ({}) moved to IN_PROGRESS (startSession={})",
                task.getId(),
                task.getTaskKey(),
                startSession
        );
        return Optional.empty();
    }

    @Override
    public void onTaskLeftInProgress(final TaskDocument task, final SessionAction sessionAction) {
        log.debug(
                "NoOpTaskSessionTrigger: task {} ({}) left IN_PROGRESS with sessionAction={}",
                task.getId(),
                task.getTaskKey(),
                sessionAction
        );
    }

    @Override
    public Optional<ActiveSessionSummary> findActiveSessionSummary(final String sessionId) {
        return Optional.empty();
    }
}
