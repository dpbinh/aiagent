package com.agentworkspace.repository.application;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.Mockito.when;

import com.agentworkspace.common.config.AppProperties;
import com.agentworkspace.common.exception.WorkspaceException;
import com.agentworkspace.repository.api.CreateRepositoryRequest;
import com.agentworkspace.repository.api.RepositoryResponse;
import com.agentworkspace.repository.domain.RepositoryDocument;
import com.agentworkspace.repository.infrastructure.RepositoryMongoRepository;
import java.nio.file.Files;
import java.nio.file.Path;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.extension.ExtendWith;
import org.junit.jupiter.api.io.TempDir;
import org.mockito.Mock;
import org.mockito.junit.jupiter.MockitoExtension;

@ExtendWith(MockitoExtension.class)
class RepositoryServiceTest {

    @TempDir
    Path tempDir;

    @Mock
    private RepositoryMongoRepository repositoryMongoRepository;

    private Path workspaceRoot;
    private RepositoryService repositoryService;

    @BeforeEach
    void setUp() throws Exception {
        workspaceRoot = tempDir.resolve("workspaces");
        Files.createDirectories(workspaceRoot);
        final AppProperties appProperties = new AppProperties(
                new AppProperties.WorkspaceProperties(workspaceRoot.toString()),
                null,
                null,
                null
        );
        repositoryService = new RepositoryService(repositoryMongoRepository, appProperties);
    }

    @Test
    void createRepositoryAcceptsValidHttpsAndSshCloneUrls() {
        when(repositoryMongoRepository.save(any(RepositoryDocument.class)))
                .thenAnswer(invocation -> invocation.getArgument(0));

        final RepositoryResponse httpsRepo = repositoryService.createRepository(new CreateRepositoryRequest(
                "https-repo",
                "https://github.com/org/repo.git",
                null,
                "main",
                null
        ));
        assertThat(httpsRepo.cloneUrl()).isEqualTo("https://github.com/org/repo.git");

        final RepositoryResponse sshRepo = repositoryService.createRepository(new CreateRepositoryRequest(
                "ssh-repo",
                "git@github.com:org/repo.git",
                null,
                "release/v1.0",
                null
        ));
        assertThat(sshRepo.cloneUrl()).isEqualTo("git@github.com:org/repo.git");
        assertThat(sshRepo.defaultBranch()).isEqualTo("release/v1.0");
    }

    @Test
    void createRepositoryRejectsArgumentInjectionCloneUrl() {
        final CreateRepositoryRequest req = new CreateRepositoryRequest(
                "evil",
                "-u./evil",
                null,
                "main",
                null
        );
        assertThatThrownBy(() -> repositoryService.createRepository(req))
                .isInstanceOf(WorkspaceException.class)
                .hasMessageContaining("Clone URL");
    }

    @Test
    void createRepositoryRejectsDisallowedCloneUrlScheme() {
        final CreateRepositoryRequest req = new CreateRepositoryRequest(
                "evil-file",
                "file:///etc/passwd",
                null,
                "main",
                null
        );
        assertThatThrownBy(() -> repositoryService.createRepository(req))
                .isInstanceOf(WorkspaceException.class)
                .hasMessageContaining("allowed scheme");
    }

    @Test
    void createRepositoryRejectsInvalidDefaultBranch() {
        for (final String badBranch : new String[]{"--upload-pack=id", "main..dev", "feat branch", "bad\nbranch"}) {
            final CreateRepositoryRequest req = new CreateRepositoryRequest(
                    "bad-branch",
                    "https://github.com/org/repo.git",
                    null,
                    badBranch,
                    null
            );
            assertThatThrownBy(() -> repositoryService.createRepository(req))
                    .isInstanceOf(WorkspaceException.class)
                    .hasMessageContaining("Invalid Git branch name");
        }
    }

    @Test
    void createRepositoryRejectsLocalPathOutsideWorkspaceRoot() throws Exception {
        final Path outsidePath = tempDir.resolve("outside-repo");
        Files.createDirectories(outsidePath);

        final CreateRepositoryRequest req = new CreateRepositoryRequest(
                "outside",
                null,
                outsidePath.toString(),
                "main",
                null
        );
        assertThatThrownBy(() -> repositoryService.createRepository(req))
                .isInstanceOf(WorkspaceException.class)
                .hasMessageContaining("outside configured workspace root");
    }
}
