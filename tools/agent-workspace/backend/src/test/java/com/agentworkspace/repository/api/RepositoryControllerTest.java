package com.agentworkspace.repository.api;

import static org.mockito.ArgumentMatchers.any;
import static org.mockito.Mockito.when;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.delete;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

import com.agentworkspace.common.config.AppProperties;
import com.agentworkspace.common.config.CorrelationIdFilter;
import com.agentworkspace.common.exception.GlobalExceptionHandler;
import com.agentworkspace.repository.application.RepositoryService;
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

@WebMvcTest(controllers = RepositoryController.class)
@Import({GlobalExceptionHandler.class, CorrelationIdFilter.class})
@EnableConfigurationProperties(AppProperties.class)
class RepositoryControllerTest {

    @Autowired
    private MockMvc mockMvc;

    @MockitoBean
    private RepositoryService repositoryService;

    @Test
    void shouldListRepositories() throws Exception {
        final RepositoryResponse repo = new RepositoryResponse(
                "repo-1",
                "agent-workspace",
                "https://github.com/example/agent-workspace.git",
                "/workspaces/repos/agent-workspace",
                "main",
                "GITHUB_TOKEN",
                Instant.now(),
                Instant.now()
        );
        when(repositoryService.listRepositories()).thenReturn(List.of(repo));

        mockMvc.perform(get("/api/repositories"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$[0].id").value("repo-1"))
                .andExpect(jsonPath("$[0].name").value("agent-workspace"))
                .andExpect(jsonPath("$[0].defaultBranch").value("main"));
    }

    @Test
    void shouldCreateRepositoryAndReturn201() throws Exception {
        final RepositoryResponse created = new RepositoryResponse(
                "repo-1",
                "demo-repo",
                "https://github.com/example/demo-repo.git",
                null,
                "main",
                null,
                Instant.now(),
                Instant.now()
        );
        when(repositoryService.createRepository(any(CreateRepositoryRequest.class))).thenReturn(created);

        mockMvc.perform(post("/api/repositories")
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("""
                                {
                                  "name": "demo-repo",
                                  "cloneUrl": "https://github.com/example/demo-repo.git",
                                  "defaultBranch": "main"
                                }
                                """))
                .andExpect(status().isCreated())
                .andExpect(jsonPath("$.id").value("repo-1"));
    }

    @Test
    void shouldDeleteRepositoryAndReturn204() throws Exception {
        mockMvc.perform(delete("/api/repositories/repo-1"))
                .andExpect(status().isNoContent());
    }
}
