package com.agentworkspace.settings.api;

import static org.assertj.core.api.Assertions.assertThat;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.Mockito.when;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.put;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

import com.agentworkspace.common.config.AppProperties;
import com.agentworkspace.common.config.CorrelationIdFilter;
import com.agentworkspace.common.exception.GlobalExceptionHandler;
import com.agentworkspace.settings.application.SettingsService;
import com.agentworkspace.settings.domain.WorkspaceSettingsDocument;
import com.agentworkspace.settings.infrastructure.WorkspaceSettingsMongoRepository;
import java.time.Instant;
import java.util.List;
import java.util.Map;
import java.util.Optional;
import java.util.Set;
import org.junit.jupiter.api.Test;
import org.mockito.Mockito;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.context.properties.EnableConfigurationProperties;
import org.springframework.boot.webmvc.test.autoconfigure.WebMvcTest;
import org.springframework.context.annotation.Import;
import org.springframework.http.MediaType;
import org.springframework.test.context.bean.override.mockito.MockitoBean;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.test.web.servlet.MvcResult;

@WebMvcTest(controllers = SettingsController.class)
@Import({GlobalExceptionHandler.class, CorrelationIdFilter.class})
@EnableConfigurationProperties(AppProperties.class)
class SettingsControllerTest {

    @Autowired
    private MockMvc mockMvc;

    @MockitoBean
    private SettingsService settingsService;

    @Test
    void shouldReturnSettingsWithSecretNamesOnlyAndNeverSecretValues() throws Exception {
        final WorkspaceSettingsResponse response = new WorkspaceSettingsResponse(
                "default",
                "repo-1",
                "ANTIGRAVITY",
                "agy",
                List.of("acp", "--stdio"),
                "/workspaces",
                3,
                true,
                List.of("GEMINI_API_KEY", "GITHUB_TOKEN"),
                Instant.now()
        );
        when(settingsService.getSettings()).thenReturn(response);

        final MvcResult result = mockMvc.perform(get("/api/settings"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.defaultProvider").value("ANTIGRAVITY"))
                .andExpect(jsonPath("$.secretEnvNames[0]").value("GEMINI_API_KEY"))
                .andExpect(jsonPath("$.secretEnvNames[1]").value("GITHUB_TOKEN"))
                .andExpect(jsonPath("$.secretEnvValues").doesNotExist())
                .andReturn();

        assertThat(result.getResponse().getContentAsString()).doesNotContain("super-secret");
    }

    @Test
    void shouldUpdateSettingsAndMaskWriteOnlySecrets() throws Exception {
        final WorkspaceSettingsResponse updated = new WorkspaceSettingsResponse(
                "default",
                "repo-1",
                "ANTIGRAVITY",
                "agy",
                List.of("acp", "--stdio"),
                "/workspaces",
                4,
                true,
                List.of("GEMINI_API_KEY"),
                Instant.now()
        );
        when(settingsService.updateSettings(any(UpdateWorkspaceSettingsRequest.class))).thenReturn(updated);

        final MvcResult result = mockMvc.perform(put("/api/settings")
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("""
                                {
                                  "defaultRepositoryId": "repo-1",
                                  "defaultProvider": "ANTIGRAVITY",
                                  "cliExecutable": "agy",
                                  "cliArgs": ["acp", "--stdio"],
                                  "workspaceRoot": "/workspaces",
                                  "maxConcurrentSessions": 4,
                                  "autoStartOnInProgress": true,
                                  "secretEnvValues": {
                                    "GEMINI_API_KEY": "sk-top-secret-value-12345"
                                  }
                                }
                                """))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.secretEnvNames[0]").value("GEMINI_API_KEY"))
                .andExpect(jsonPath("$.secretEnvValues").doesNotExist())
                .andReturn();

        assertThat(result.getResponse().getContentAsString()).doesNotContain("sk-top-secret-value-12345");
    }

    @Test
    void shouldNeverLeakSecretsInServiceResponseOrToString() {
        final WorkspaceSettingsMongoRepository repo = Mockito.mock(WorkspaceSettingsMongoRepository.class);
        final WorkspaceSettingsDocument existing = new WorkspaceSettingsDocument();
        existing.setId("default");
        when(repo.findById("default")).thenReturn(Optional.of(existing));
        when(repo.save(any(WorkspaceSettingsDocument.class))).thenAnswer(inv -> inv.getArgument(0));

        final AppProperties props = new AppProperties(null, null, null, null);
        final SettingsService service = new SettingsService(repo, props);

        final UpdateWorkspaceSettingsRequest request = new UpdateWorkspaceSettingsRequest(
                "repo-1",
                "ANTIGRAVITY",
                "agy",
                List.of("acp", "--stdio"),
                "/workspaces",
                3,
                true,
                Map.of("GEMINI_API_KEY", "sk-ultra-secret-999"),
                Set.of()
        );

        final WorkspaceSettingsResponse response = service.updateSettings(request);
        assertThat(response.secretEnvNames()).containsExactly("GEMINI_API_KEY");
        assertThat(response.toString()).doesNotContain("sk-ultra-secret-999");
        assertThat(request.toString()).doesNotContain("sk-ultra-secret-999");
        assertThat(existing.toString()).doesNotContain("sk-ultra-secret-999");
        assertThat(service.resolveSecretEnvMap()).containsEntry("GEMINI_API_KEY", "sk-ultra-secret-999");
    }
}
