package com.agentworkspace.workspace;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

import com.agentworkspace.common.config.AppProperties;
import com.agentworkspace.common.exception.WorkspaceException;
import com.agentworkspace.repository.domain.RepositoryDocument;
import com.agentworkspace.workspace.application.GitWorktreeService;
import com.agentworkspace.workspace.domain.ChangedFile;
import com.agentworkspace.workspace.domain.FileChangeStatus;
import com.agentworkspace.workspace.domain.GitDiffResult;
import com.agentworkspace.workspace.domain.GitStatusInfo;
import com.agentworkspace.workspace.domain.WorktreeInfo;
import com.agentworkspace.workspace.git.GitCommandRunner;
import java.io.IOException;
import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.nio.file.Path;
import java.util.List;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.io.TempDir;

class GitWorktreeServiceTest {

    @TempDir
    Path tempDir;

    private Path baseRepoDir;
    private Path workspaceRoot;
    private GitCommandRunner gitCommandRunner;
    private GitWorktreeService gitWorktreeService;
    private RepositoryDocument repository;

    @BeforeEach
    void setUp() throws Exception {
        workspaceRoot = tempDir.resolve("workspaces");
        baseRepoDir = workspaceRoot.resolve("repos").resolve("source-repo");
        Files.createDirectories(baseRepoDir);
        Files.createDirectories(workspaceRoot);

        final AppProperties appProperties = new AppProperties(
                new AppProperties.WorkspaceProperties(workspaceRoot.toString()),
                null,
                null,
                null
        );
        gitCommandRunner = new GitCommandRunner(appProperties);
        gitWorktreeService = new GitWorktreeService(gitCommandRunner, appProperties);

        initBaseGitRepo();

        repository = new RepositoryDocument();
        repository.setId("repo-1");
        repository.setName("sample-repo");
        repository.setLocalPath(baseRepoDir.toString());
        repository.setDefaultBranch("main");
    }

    @Test
    void createInspectDiffAndRemoveWorktreeEndToEnd() throws Exception {
        final WorktreeInfo worktree = gitWorktreeService.createWorktree(
                repository,
                "TASK-101",
                "sess-1234567890"
        );

        assertThat(worktree.branchName()).isEqualTo("agent/task-101-sess-123");
        assertThat(worktree.baseBranch()).isEqualTo("main");
        final Path wtPath = Path.of(worktree.worktreePath());
        assertThat(Files.isDirectory(wtPath)).isTrue();
        assertThat(Files.readString(wtPath.resolve("README.md"))).isEqualTo("# Sample Repo\n");

        // Modify tracked file, add untracked file, delete tracked file
        Files.writeString(wtPath.resolve("README.md"), "# Sample Repo\nUpdated line\n", StandardCharsets.UTF_8);
        Files.writeString(wtPath.resolve("new-file.txt"), "hello\nworld\n", StandardCharsets.UTF_8);
        Files.delete(wtPath.resolve("notes.txt"));

        final List<ChangedFile> changedFiles = gitWorktreeService.getChangedFiles(worktree.worktreePath());
        assertThat(changedFiles).hasSize(3);
        assertThat(changedFiles).anySatisfy(f -> {
            assertThat(f.path()).isEqualTo("README.md");
            assertThat(f.status()).isEqualTo(FileChangeStatus.MODIFIED);
            assertThat(f.untracked()).isFalse();
        });
        assertThat(changedFiles).anySatisfy(f -> {
            assertThat(f.path()).isEqualTo("new-file.txt");
            assertThat(f.status()).isEqualTo(FileChangeStatus.ADDED);
            assertThat(f.untracked()).isTrue();
        });
        assertThat(changedFiles).anySatisfy(f -> {
            assertThat(f.path()).isEqualTo("notes.txt");
            assertThat(f.status()).isEqualTo(FileChangeStatus.DELETED);
            assertThat(f.untracked()).isFalse();
        });

        // Verify diff for modified tracked file
        final GitDiffResult modifiedDiff = gitWorktreeService.getDiff(worktree.worktreePath(), "README.md");
        assertThat(modifiedDiff.filePath()).isEqualTo("README.md");
        assertThat(modifiedDiff.status()).isEqualTo(FileChangeStatus.MODIFIED);
        assertThat(modifiedDiff.binary()).isFalse();
        assertThat(modifiedDiff.diff()).contains("+Updated line");

        // Verify diff for untracked file
        final GitDiffResult untrackedDiff = gitWorktreeService.getDiff(worktree.worktreePath(), "new-file.txt");
        assertThat(untrackedDiff.filePath()).isEqualTo("new-file.txt");
        assertThat(untrackedDiff.status()).isEqualTo(FileChangeStatus.ADDED);
        assertThat(untrackedDiff.binary()).isFalse();
        assertThat(untrackedDiff.diff()).contains("--- /dev/null").contains("+hello").contains("+world");

        // Verify git info
        final GitStatusInfo gitInfo = gitWorktreeService.getGitInfo(worktree.worktreePath());
        assertThat(gitInfo.branchName()).isEqualTo("agent/task-101-sess-123");
        assertThat(gitInfo.dirty()).isTrue();
        assertThat(gitInfo.recentCommits()).hasSize(1);
        assertThat(gitInfo.recentCommits().getFirst().message()).isEqualTo("Initial commit");

        // Safety rule: refuse removing dirty worktree when force=false
        assertThatThrownBy(() -> gitWorktreeService.removeWorktree(worktree.worktreePath(), false))
                .isInstanceOf(WorkspaceException.class)
                .hasMessageContaining("uncommitted changes");
        assertThat(Files.isDirectory(wtPath)).isTrue();

        // Force removal cleans up dirty worktree
        gitWorktreeService.removeWorktree(worktree.worktreePath(), true);
        assertThat(Files.exists(wtPath)).isFalse();
    }

    @Test
    void removeCleanWorktreeWithoutForceSucceeds() {
        final WorktreeInfo worktree = gitWorktreeService.createWorktree(
                repository,
                "TASK-102",
                "sess-clean-01"
        );
        final Path wtPath = Path.of(worktree.worktreePath());
        assertThat(Files.isDirectory(wtPath)).isTrue();

        final GitStatusInfo info = gitWorktreeService.getGitInfo(worktree.worktreePath());
        assertThat(info.dirty()).isFalse();

        gitWorktreeService.removeWorktree(worktree.worktreePath(), false);
        assertThat(Files.exists(wtPath)).isFalse();
    }

    @Test
    void getDiffRejectsPathTraversal() {
        final WorktreeInfo worktree = gitWorktreeService.createWorktree(
                repository,
                "TASK-103",
                "sess-traverse"
        );

        assertThatThrownBy(() -> gitWorktreeService.getDiff(worktree.worktreePath(), "../../etc/passwd"))
                .isInstanceOf(WorkspaceException.class)
                .hasMessageContaining("escapes worktree boundary");
    }

    @Test
    void getDiffRejectsUntrackedSymlinkPointingOutsideWorktree() throws Exception {
        final Path outsideSecret = tempDir.resolve("outside-secret.txt");
        Files.writeString(outsideSecret, "TOP_SECRET_DATA\n", StandardCharsets.UTF_8);

        final WorktreeInfo worktree = gitWorktreeService.createWorktree(
                repository,
                "TASK-104",
                "sess-symlink"
        );
        final Path wtPath = Path.of(worktree.worktreePath());
        Files.createSymbolicLink(wtPath.resolve("evil-link.txt"), outsideSecret);

        assertThatThrownBy(() -> gitWorktreeService.getDiff(worktree.worktreePath(), "evil-link.txt"))
                .isInstanceOf(WorkspaceException.class)
                .hasMessageContaining("Symbolic links cannot be read directly");

        // Also reject symlinked parent directory pointing outside worktree
        final Path outsideDir = tempDir.resolve("outside-dir");
        Files.createDirectories(outsideDir);
        Files.writeString(outsideDir.resolve("secret.txt"), "MORE_SECRET\n", StandardCharsets.UTF_8);
        Files.createSymbolicLink(wtPath.resolve("linked-dir"), outsideDir);

        assertThatThrownBy(() -> gitWorktreeService.getDiff(worktree.worktreePath(), "linked-dir/secret.txt"))
                .isInstanceOf(WorkspaceException.class)
                .hasMessageContaining("escapes worktree boundary");
    }

    @Test
    void createWorktreeRejectsLocalPathOutsideWorkspaceRoot() throws Exception {
        final Path outsideRepo = tempDir.resolve("outside-repo");
        Files.createDirectories(outsideRepo);

        final RepositoryDocument outside = new RepositoryDocument();
        outside.setId("repo-outside");
        outside.setName("outside");
        outside.setLocalPath(outsideRepo.toString());
        outside.setDefaultBranch("main");

        assertThatThrownBy(() -> gitWorktreeService.createWorktree(outside, "TASK-105", "sess-outside"))
                .isInstanceOf(WorkspaceException.class)
                .hasMessageContaining("outside configured workspace root");
    }

    @Test
    void createWorktreeRejectsArgumentInjectionInCloneUrlAndDefaultBranch() {
        final RepositoryDocument optionInjectionUrl = new RepositoryDocument();
        optionInjectionUrl.setId("repo-inject-url");
        optionInjectionUrl.setName("inject-url");
        optionInjectionUrl.setCloneUrl("--upload-pack=touch /tmp/pwned");
        optionInjectionUrl.setDefaultBranch("main");

        assertThatThrownBy(() -> gitWorktreeService.createWorktree(optionInjectionUrl, "TASK-106", "sess-inj-1"))
                .isInstanceOf(WorkspaceException.class)
                .hasMessageContaining("Clone URL");

        final RepositoryDocument disallowedSchemeUrl = new RepositoryDocument();
        disallowedSchemeUrl.setId("repo-file-url");
        disallowedSchemeUrl.setName("file-url");
        disallowedSchemeUrl.setCloneUrl("file:///etc/passwd");
        disallowedSchemeUrl.setDefaultBranch("main");

        assertThatThrownBy(() -> gitWorktreeService.createWorktree(disallowedSchemeUrl, "TASK-107", "sess-inj-2"))
                .isInstanceOf(WorkspaceException.class)
                .hasMessageContaining("allowed scheme");

        final RepositoryDocument invalidBranch = new RepositoryDocument();
        invalidBranch.setId("repo-bad-branch");
        invalidBranch.setName("bad-branch");
        invalidBranch.setLocalPath(baseRepoDir.toString());
        invalidBranch.setDefaultBranch("--orphan");

        assertThatThrownBy(() -> gitWorktreeService.createWorktree(invalidBranch, "TASK-108", "sess-inj-3"))
                .isInstanceOf(WorkspaceException.class)
                .hasMessageContaining("Invalid Git branch name");
    }

    @Test
    void gitCommandRunnerRejectsWorkingDirectoryOutsideAllowedRoots() throws IOException {
        final Path outsideDir = tempDir.resolve("outside");
        Files.createDirectories(outsideDir);

        assertThatThrownBy(() -> gitCommandRunner.run(outsideDir, List.of("status")))
                .isInstanceOf(WorkspaceException.class)
                .hasMessageContaining("outside the configured workspace root");
    }

    private void initBaseGitRepo() throws Exception {
        final List<Path> allowed = List.of(baseRepoDir);
        gitCommandRunner.runChecked(baseRepoDir, List.of("init", "-b", "main"), allowed, "git init failed");
        gitCommandRunner.runChecked(baseRepoDir, List.of("config", "user.name", "Test User"), allowed, "config name");
        gitCommandRunner.runChecked(baseRepoDir, List.of("config", "user.email", "test@example.com"), allowed, "config email");
        Files.writeString(baseRepoDir.resolve("README.md"), "# Sample Repo\n", StandardCharsets.UTF_8);
        Files.writeString(baseRepoDir.resolve("notes.txt"), "initial notes\n", StandardCharsets.UTF_8);
        gitCommandRunner.runChecked(baseRepoDir, List.of("add", "."), allowed, "git add failed");
        gitCommandRunner.runChecked(baseRepoDir, List.of("commit", "-m", "Initial commit"), allowed, "git commit failed");
    }
}
