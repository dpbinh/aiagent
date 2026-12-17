package com.agentworkspace.task.api;

import com.agentworkspace.task.application.TaskService;
import jakarta.validation.Valid;
import lombok.RequiredArgsConstructor;
import org.springframework.http.HttpStatus;
import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PatchMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;

@RestController
@RequestMapping("/api")
@RequiredArgsConstructor
public class TaskController {

    private final TaskService taskService;

    @GetMapping("/boards/{boardId}")
    public BoardResponse getBoard(@PathVariable final String boardId) {
        return taskService.getBoard(boardId);
    }

    @PostMapping("/tasks")
    public ResponseEntity<TaskResponse> createTask(@Valid @RequestBody final CreateTaskRequest request) {
        final TaskResponse created = taskService.createTask(request);
        return ResponseEntity.status(HttpStatus.CREATED).body(created);
    }

    @GetMapping("/tasks/{taskId}")
    public TaskResponse getTask(@PathVariable final String taskId) {
        return taskService.getTask(taskId);
    }

    @PatchMapping("/tasks/{taskId}")
    public TaskResponse updateTask(
            @PathVariable final String taskId,
            @Valid @RequestBody final UpdateTaskRequest request
    ) {
        return taskService.updateTask(taskId, request);
    }

    @PostMapping("/tasks/{taskId}/transition")
    public TransitionTaskResponse transitionTask(
            @PathVariable final String taskId,
            @Valid @RequestBody final TransitionTaskRequest request
    ) {
        return taskService.transitionTask(taskId, request);
    }
}
