package com.agentworkspace.task.api;

import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.eq;
import static org.mockito.Mockito.when;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.header;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

import com.agentworkspace.common.config.AppProperties;
import com.agentworkspace.common.config.CorrelationIdFilter;
import com.agentworkspace.common.exception.GlobalExceptionHandler;
import com.agentworkspace.common.exception.ResourceNotFoundException;
import com.agentworkspace.common.exception.TaskTransitionException;
import com.agentworkspace.task.application.TaskService;
import com.agentworkspace.task.domain.TaskPriority;
import com.agentworkspace.task.domain.TaskStatus;
import java.time.Instant;
import java.util.List;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.context.properties.EnableConfigurationProperties;
import org.springframework.boot.webmvc.test.autoconfigure.WebMvcTest;
import org.springframework.context.annotation.Import;
import org.springframework.http.MediaType;
import org.springframework.test.context.bean.override.mockito.MockitoBean;
import org.springframework.test.web.servlet.MockMvc;

@WebMvcTest(controllers = TaskController.class)
@Import({GlobalExceptionHandler.class, CorrelationIdFilter.class})
@EnableConfigurationProperties(AppProperties.class)
class TaskControllerTest {

    @Autowired
    private MockMvc mockMvc;

    @MockitoBean
    private TaskService taskService;

    @Test
    void shouldGetBoardWithAllColumns() throws Exception {
        final TaskResponse sample = sampleTask("task-1", "TASK-101", TaskStatus.TODO);
        final BoardResponse board = new BoardResponse("default", List.of(
                new BoardColumnResponse(TaskStatus.BACKLOG, List.of()),
                new BoardColumnResponse(TaskStatus.TODO, List.of(sample)),
                new BoardColumnResponse(TaskStatus.IN_PROGRESS, List.of()),
                new BoardColumnResponse(TaskStatus.REVIEW, List.of()),
                new BoardColumnResponse(TaskStatus.DONE, List.of())
        ));
        when(taskService.getBoard("default")).thenReturn(board);

        mockMvc.perform(get("/api/boards/default"))
                .andExpect(status().isOk())
                .andExpect(header().exists(CorrelationIdFilter.CORRELATION_ID_HEADER))
                .andExpect(jsonPath("$.boardId").value("default"))
                .andExpect(jsonPath("$.columns.length()").value(5))
                .andExpect(jsonPath("$.columns[1].status").value("TODO"))
                .andExpect(jsonPath("$.columns[1].tasks[0].taskKey").value("TASK-101"));
    }

    @Test
    void shouldCreateTaskAndReturn201() throws Exception {
        final TaskResponse created = sampleTask("task-1", "TASK-101", TaskStatus.BACKLOG);
        when(taskService.createTask(any(CreateTaskRequest.class))).thenReturn(created);

        mockMvc.perform(post("/api/tasks")
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("""
                                {
                                  "title": "Build Kanban UI",
                                  "description": "Implement drag and drop",
                                  "priority": "HIGH"
                                }
                                """))
                .andExpect(status().isCreated())
                .andExpect(jsonPath("$.id").value("task-1"))
                .andExpect(jsonPath("$.taskKey").value("TASK-101"));
    }

    @Test
    void shouldRejectBlankTitleWithValidationError() throws Exception {
        mockMvc.perform(post("/api/tasks")
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("""
                                {
                                  "title": "   "
                                }
                                """))
                .andExpect(status().isBadRequest())
                .andExpect(jsonPath("$.code").value("VALIDATION_ERROR"))
                .andExpect(jsonPath("$.details.title").exists());
    }

    @Test
    void shouldTransitionTaskIdempotently() throws Exception {
        final TaskResponse moved = sampleTask("task-1", "TASK-101", TaskStatus.IN_PROGRESS);
        when(taskService.transitionTask(eq("task-1"), any(TransitionTaskRequest.class)))
                .thenReturn(new TransitionTaskResponse(moved, "sess-1", false));

        mockMvc.perform(post("/api/tasks/task-1/transition")
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("""
                                {
                                  "targetStatus": "IN_PROGRESS",
                                  "order": 0,
                                  "idempotencyKey": "drag-001"
                                }
                                """))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.task.status").value("IN_PROGRESS"))
                .andExpect(jsonPath("$.sessionId").value("sess-1"))
                .andExpect(jsonPath("$.idempotentReplay").value(false));
    }

    @Test
    void shouldReturnConflictOnIllegalTransition() throws Exception {
        when(taskService.transitionTask(eq("task-1"), any(TransitionTaskRequest.class)))
                .thenThrow(new TaskTransitionException("Cannot jump from BACKLOG to DONE"));

        mockMvc.perform(post("/api/tasks/task-1/transition")
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("""
                                {
                                  "targetStatus": "DONE"
                                }
                                """))
                .andExpect(status().isConflict())
                .andExpect(jsonPath("$.code").value("INVALID_TASK_TRANSITION"))
                .andExpect(jsonPath("$.correlationId").isNotEmpty());
    }

    @Test
    void shouldReturn404WhenTaskNotFound() throws Exception {
        when(taskService.getTask("missing-id"))
                .thenThrow(new ResourceNotFoundException("Task", "missing-id"));

        mockMvc.perform(get("/api/tasks/missing-id"))
                .andExpect(status().isNotFound())
                .andExpect(jsonPath("$.code").value("RESOURCE_NOT_FOUND"));
    }

    private TaskResponse sampleTask(final String id, final String taskKey, final TaskStatus status) {
        return new TaskResponse(
                id,
                "default",
                taskKey,
                "Build Kanban UI",
                "Implement drag and drop",
                status,
                TaskPriority.HIGH,
                List.of("frontend"),
                0,
                "repo-1",
                null,
                null,
                "local-user",
                Instant.now(),
                Instant.now()
        );
    }
}
