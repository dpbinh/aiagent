package com.agentworkspace.session.api;

import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.eq;
import static org.mockito.Mockito.when;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

import com.agentworkspace.agent.domain.AgentCapabilities;
import com.agentworkspace.common.config.AppProperties;
import com.agentworkspace.common.config.CorrelationIdFilter;
import com.agentworkspace.common.exception.GlobalExceptionHandler;
import com.agentworkspace.common.exception.SessionException;
import com.agentworkspace.event.domain.EventEnvelope;
import com.agentworkspace.event.domain.EventType;
import com.agentworkspace.session.application.SessionManager;
import com.agentworkspace.session.domain.DeliveryStatus;
import com.agentworkspace.session.domain.MessageRole;
import com.agentworkspace.session.domain.SessionStatus;
import com.agentworkspace.workspace.domain.ChangedFile;
import com.agentworkspace.workspace.domain.FileChangeStatus;
import com.agentworkspace.workspace.domain.GitDiffResult;
import com.agentworkspace.workspace.domain.GitStatusInfo;
import java.time.Instant;
import java.util.List;
import java.util.Map;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.context.properties.EnableConfigurationProperties;
import org.springframework.boot.webmvc.test.autoconfigure.WebMvcTest;
import org.springframework.context.annotation.Import;
import org.springframework.http.HttpStatus;
import org.springframework.http.MediaType;
import org.springframework.test.context.bean.override.mockito.MockitoBean;
import org.springframework.test.web.servlet.MockMvc;

@WebMvcTest(controllers = SessionController.class)
@Import({GlobalExceptionHandler.class, CorrelationIdFilter.class})
@EnableConfigurationProperties(AppProperties.class)
class SessionControllerTest {

    @Autowired
    private MockMvc mockMvc;

    @MockitoBean
    private SessionManager sessionManager;

    @Test
    void shouldListAndCreateTaskSessions() throws Exception {
        final SessionSummaryResponse summary = new SessionSummaryResponse(
                "sess-1", "task-1", "TASK-101", "MOCK", "ext-1",
                SessionStatus.RUNNING, "/workspaces/worktrees/sess-1", "agent/task-101-sess1",
                1234L, new AgentCapabilities(true, false, true, true, true),
                Instant.now(), null, Instant.now(), null, null
        );
        when(sessionManager.listTaskSessions("task-1")).thenReturn(List.of(summary));
        when(sessionManager.createAndStartSession(eq("task-1"), any())).thenReturn(sampleDetail("sess-1", SessionStatus.STARTING));

        mockMvc.perform(get("/api/tasks/task-1/sessions"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$[0].id").value("sess-1"))
                .andExpect(jsonPath("$[0].status").value("RUNNING"));

        mockMvc.perform(post("/api/tasks/task-1/sessions")
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("""
                                {"provider":"MOCK"}
                                """))
                .andExpect(status().isCreated())
                .andExpect(jsonPath("$.id").value("sess-1"))
                .andExpect(jsonPath("$.status").value("STARTING"));
    }

    @Test
    void shouldGetSessionDetailAndSendMessage() throws Exception {
        when(sessionManager.getSessionDetail("sess-1")).thenReturn(sampleDetail("sess-1", SessionStatus.RUNNING));
        when(sessionManager.sendMessage("sess-1", "Add validation"))
                .thenReturn(new MessageResponse("msg-1", "sess-1", null, MessageRole.USER, "Add validation", DeliveryStatus.SENT, Instant.now()));

        mockMvc.perform(get("/api/sessions/sess-1"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.id").value("sess-1"))
                .andExpect(jsonPath("$.capabilities.supportsResume").value(true));

        mockMvc.perform(post("/api/sessions/sess-1/messages")
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("""
                                {"content":"Add validation"}
                                """))
                .andExpect(status().isCreated())
                .andExpect(jsonPath("$.id").value("msg-1"))
                .andExpect(jsonPath("$.deliveryStatus").value("SENT"));
    }

    @Test
    void shouldReturn409WhenSendingMessageToNotReadySession() throws Exception {
        when(sessionManager.sendMessage("sess-1", "Hello"))
                .thenThrow(new SessionException("SESSION_NOT_READY", "Session is STOPPED", HttpStatus.CONFLICT));

        mockMvc.perform(post("/api/sessions/sess-1/messages")
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("""
                                {"content":"Hello"}
                                """))
                .andExpect(status().isConflict())
                .andExpect(jsonPath("$.code").value("SESSION_NOT_READY"));
    }

    @Test
    void shouldResolvePermissionCancelAndResumeSession() throws Exception {
        when(sessionManager.resolvePermission(eq("sess-1"), any(ResolvePermissionRequest.class)))
                .thenReturn(sampleDetail("sess-1", SessionStatus.RUNNING));
        when(sessionManager.cancelSession("sess-1"))
                .thenReturn(sampleDetail("sess-1", SessionStatus.STOPPED));
        when(sessionManager.resumeSession("sess-1"))
                .thenThrow(new UnsupportedOperationException("Agent does not support resume"));

        mockMvc.perform(post("/api/sessions/sess-1/permissions")
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("""
                                {"requestId":"perm-1","decision":"ALLOW","optionId":"allow-once"}
                                """))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.status").value("RUNNING"));

        mockMvc.perform(post("/api/sessions/sess-1/cancel"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.status").value("STOPPED"));

        mockMvc.perform(post("/api/sessions/sess-1/resume"))
                .andExpect(status().isConflict())
                .andExpect(jsonPath("$.code").value("UNSUPPORTED_CAPABILITY"));
    }

    @Test
    void shouldReturnEventsFilesDiffAndGitInfo() throws Exception {
        when(sessionManager.getSessionEvents("sess-1", 5L, 200))
                .thenReturn(List.of(new EventEnvelope("evt-6", "task-1", "sess-1", EventType.AGENT_MESSAGE, Instant.now(), 6L, Map.of("text", "hi"))));
        when(sessionManager.getChangedFiles("sess-1"))
                .thenReturn(List.of(new ChangedFile("README.md", null, FileChangeStatus.MODIFIED, false)));
        when(sessionManager.getDiff("sess-1", "README.md"))
                .thenReturn(new GitDiffResult("README.md", FileChangeStatus.MODIFIED, "+hello", false));
        when(sessionManager.getGitInfo("sess-1"))
                .thenReturn(new GitStatusInfo("agent/task-101-sess1", "/workspaces/worktrees/sess-1", true, 1, 0, List.of()));

        mockMvc.perform(get("/api/sessions/sess-1/events").param("afterSequence", "5"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$[0].sequence").value(6));

        mockMvc.perform(get("/api/sessions/sess-1/files"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$[0].path").value("README.md"));

        mockMvc.perform(get("/api/sessions/sess-1/diff").param("path", "README.md"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.diff").value("+hello"));

        mockMvc.perform(get("/api/sessions/sess-1/git"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.branchName").value("agent/task-101-sess1"))
                .andExpect(jsonPath("$.dirty").value(true));
    }

    private SessionDetailResponse sampleDetail(final String id, final SessionStatus status) {
        return new SessionDetailResponse(
                id, "task-1", "TASK-101", "default", "MOCK", "ext-1",
                status, "/workspaces/worktrees/" + id, "agent/task-101-sess1", 1234L,
                new AgentCapabilities(true, false, true, true, true),
                List.of(), List.of(), List.of(),
                Instant.now(), null, Instant.now(), null, null
        );
    }
}
