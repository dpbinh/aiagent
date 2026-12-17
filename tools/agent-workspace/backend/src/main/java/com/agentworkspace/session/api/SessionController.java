package com.agentworkspace.session.api;

import com.agentworkspace.event.application.EventService;
import com.agentworkspace.event.domain.EventEnvelope;
import com.agentworkspace.session.application.SessionManager;
import com.agentworkspace.workspace.domain.ChangedFile;
import com.agentworkspace.workspace.domain.GitDiffResult;
import com.agentworkspace.workspace.domain.GitStatusInfo;
import jakarta.validation.Valid;
import java.util.List;
import lombok.RequiredArgsConstructor;
import org.springframework.http.HttpStatus;
import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;

@RestController
@RequestMapping("/api")
@RequiredArgsConstructor
public class SessionController {

    private final SessionManager sessionManager;

    @GetMapping("/tasks/{taskId}/sessions")
    public ResponseEntity<List<SessionSummaryResponse>> listTaskSessions(@PathVariable final String taskId) {
        return ResponseEntity.ok(sessionManager.listTaskSessions(taskId));
    }

    @PostMapping("/tasks/{taskId}/sessions")
    public ResponseEntity<SessionDetailResponse> createSession(
            @PathVariable final String taskId,
            @RequestBody(required = false) final CreateSessionRequest request
    ) {
        return ResponseEntity.status(HttpStatus.CREATED)
                .body(sessionManager.createAndStartSession(taskId, request));
    }

    @GetMapping("/sessions/{sessionId}")
    public ResponseEntity<SessionDetailResponse> getSession(@PathVariable final String sessionId) {
        return ResponseEntity.ok(sessionManager.getSessionDetail(sessionId));
    }

    @PostMapping("/sessions/{sessionId}/messages")
    public ResponseEntity<MessageResponse> sendMessage(
            @PathVariable final String sessionId,
            @Valid @RequestBody final SendMessageRequest request
    ) {
        return ResponseEntity.status(HttpStatus.CREATED)
                .body(sessionManager.sendMessage(sessionId, request.content()));
    }

    @PostMapping("/sessions/{sessionId}/permissions")
    public ResponseEntity<SessionDetailResponse> resolvePermission(
            @PathVariable final String sessionId,
            @Valid @RequestBody final ResolvePermissionRequest request
    ) {
        return ResponseEntity.ok(sessionManager.resolvePermission(sessionId, request));
    }

    @PostMapping("/sessions/{sessionId}/cancel")
    public ResponseEntity<SessionDetailResponse> cancelSession(@PathVariable final String sessionId) {
        return ResponseEntity.ok(sessionManager.cancelSession(sessionId));
    }

    @PostMapping("/sessions/{sessionId}/resume")
    public ResponseEntity<SessionDetailResponse> resumeSession(@PathVariable final String sessionId) {
        return ResponseEntity.ok(sessionManager.resumeSession(sessionId));
    }

    @GetMapping("/sessions/{sessionId}/events")
    public ResponseEntity<List<EventEnvelope>> getEvents(
            @PathVariable final String sessionId,
            @RequestParam(defaultValue = "0") final long afterSequence,
            @RequestParam(defaultValue = "" + EventService.DEFAULT_EVENT_LIMIT) final int limit
    ) {
        return ResponseEntity.ok(sessionManager.getSessionEvents(sessionId, afterSequence, limit));
    }

    @GetMapping("/sessions/{sessionId}/files")
    public ResponseEntity<List<ChangedFile>> getChangedFiles(@PathVariable final String sessionId) {
        return ResponseEntity.ok(sessionManager.getChangedFiles(sessionId));
    }

    @GetMapping("/sessions/{sessionId}/diff")
    public ResponseEntity<GitDiffResult> getDiff(
            @PathVariable final String sessionId,
            @RequestParam final String path
    ) {
        return ResponseEntity.ok(sessionManager.getDiff(sessionId, path));
    }

    @GetMapping("/sessions/{sessionId}/git")
    public ResponseEntity<GitStatusInfo> getGitInfo(@PathVariable final String sessionId) {
        return ResponseEntity.ok(sessionManager.getGitInfo(sessionId));
    }
}
