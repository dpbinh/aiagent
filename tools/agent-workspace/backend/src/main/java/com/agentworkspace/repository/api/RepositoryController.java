package com.agentworkspace.repository.api;

import com.agentworkspace.repository.application.RepositoryService;
import jakarta.validation.Valid;
import java.util.List;
import lombok.RequiredArgsConstructor;
import org.springframework.http.HttpStatus;
import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.DeleteMapping;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PatchMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;

@RestController
@RequestMapping("/api/repositories")
@RequiredArgsConstructor
public class RepositoryController {

    private final RepositoryService repositoryService;

    @GetMapping
    public List<RepositoryResponse> listRepositories() {
        return repositoryService.listRepositories();
    }

    @GetMapping("/{id}")
    public RepositoryResponse getRepository(@PathVariable final String id) {
        return repositoryService.getRepository(id);
    }

    @PostMapping
    public ResponseEntity<RepositoryResponse> createRepository(@Valid @RequestBody final CreateRepositoryRequest request) {
        final RepositoryResponse created = repositoryService.createRepository(request);
        return ResponseEntity.status(HttpStatus.CREATED).body(created);
    }

    @PatchMapping("/{id}")
    public RepositoryResponse updateRepository(
            @PathVariable final String id,
            @Valid @RequestBody final UpdateRepositoryRequest request
    ) {
        return repositoryService.updateRepository(id, request);
    }

    @DeleteMapping("/{id}")
    public ResponseEntity<Void> deleteRepository(@PathVariable final String id) {
        repositoryService.deleteRepository(id);
        return ResponseEntity.noContent().build();
    }
}
