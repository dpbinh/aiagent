package com.agentworkspace.workspace.application;

import com.agentworkspace.common.config.AppProperties;
import com.agentworkspace.common.exception.WorkspaceException;
import com.agentworkspace.repository.domain.RepositoryDocument;
import com.agentworkspace.repository.domain.RepositoryInputValidator;
import com.agentworkspace.workspace.domain.ChangedFile;
import com.agentworkspace.workspace.domain.FileChangeStatus;
import com.agentworkspace.workspace.domain.GitCommitInfo;
import com.agentworkspace.workspace.domain.GitDiffResult;
import com.agentworkspace.workspace.domain.GitStatusInfo;
import com.agentworkspace.workspace.domain.WorktreeInfo;
import com.agentworkspace.workspace.git.GitCommandResult;
import com.agentworkspace.workspace.git.GitCommandRunner;
import java.io.IOException;
import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.nio.file.LinkOption;
import java.nio.file.Path;
import java.time.Instant;
import java.util.ArrayList;
import java.util.List;
import java.util.Locale;
import java.util.concurrent.ConcurrentHashMap;
import java.util.concurrent.locks.ReentrantLock;
import lombok.RequiredArgsConstructor;
import lombok.extern.slf4j.Slf4j;
import org.springframework.stereotype.Service;

@Slf4j
@Service
@RequiredArgsConstructor
public class GitWorktreeService {

    private static final int BINARY_SNIFF_BYTES = 8192;
    private static final int MAX_RECENT_COMMITS = 20;

    private final GitCommandRunner gitCommandRunner;
    private final AppProperties appProperties;
    private final ConcurrentHashMap<String, ReentrantLock> repoLocks = new ConcurrentHashMap<>();

    public WorktreeInfo createWorktree(
            final RepositoryDocument repo,
            final String taskKey,
            final String sessionId
    ) {
        if (repo == null) {
            throw new WorkspaceException("INVALID_REPOSITORY", "Repository must not be null");
        }
        if (taskKey == null || taskKey.isBlank()) {
            throw new WorkspaceException("INVALID_ARGUMENT", "taskKey must not be blank");
        }
        if (sessionId == null || sessionId.isBlank()) {
            throw new WorkspaceException("INVALID_ARGUMENT", "sessionId must not be blank");
        }

        final String lockKey = resolveLockKey(repo);
        final ReentrantLock lock = repoLocks.computeIfAbsent(lockKey, ignored -> new ReentrantLock());
        lock.lock();
        try {
            final Path baseRepoPath = resolveBaseRepositoryPath(repo);
            final List<Path> allowedRoots = List.of(baseRepoPath);

            final String baseBranch = resolveBaseBranch(repo, baseRepoPath, allowedRoots);
            final String sanitizedTaskKey = sanitizeSegment(taskKey.toLowerCase(Locale.ROOT));
            final String sanitizedSessionId = sanitizeSegment(sessionId);
            final String shortSessionId = sanitizedSessionId.length() > 8
                    ? sanitizedSessionId.substring(0, 8)
                    : sanitizedSessionId;
            final String branchName = "agent/" + sanitizedTaskKey + "-" + shortSessionId;

            final Path worktreesDir = workspaceRoot().resolve("worktrees");
            ensureDirectoryExists(worktreesDir);
            final Path worktreePath = gitCommandRunner.canonicalizePath(worktreesDir.resolve(sanitizedSessionId));

            gitCommandRunner.runChecked(
                    baseRepoPath,
                    List.of("worktree", "add", "-b", branchName, "--", worktreePath.toString(), baseBranch),
                    allowedRoots,
                    "Failed to create Git worktree for session " + sessionId
            );

            log.info("Created worktree at {} on branch {} (base={})", worktreePath, branchName, baseBranch);
            return new WorktreeInfo(worktreePath.toString(), branchName, baseBranch);
        } finally {
            lock.unlock();
        }
    }

    public List<ChangedFile> getChangedFiles(final String worktreePath) {
        final Path wtPath = resolveWorktreePath(worktreePath);
        final GitCommandResult result = gitCommandRunner.runChecked(
                wtPath,
                List.of("-c", "core.quotepath=false", "status", "--porcelain=v1", "-uall"),
                "Failed to inspect changed files in worktree"
        );
        return parsePorcelainStatus(result.stdout());
    }

    public GitDiffResult getDiff(final String worktreePath, final String filePath) {
        final Path wtPath = resolveWorktreePath(worktreePath);
        final Path targetFile = validateRelativeFilePath(wtPath, filePath);
        final String normalizedRelativePath = wtPath.relativize(targetFile).toString().replace('\\', '/');

        final GitCommandResult statusResult = gitCommandRunner.runChecked(
                wtPath,
                List.of("-c", "core.quotepath=false", "status", "--porcelain=v1", "-uall", "--", normalizedRelativePath),
                "Failed to inspect file status for " + normalizedRelativePath
        );
        final List<ChangedFile> entries = parsePorcelainStatus(statusResult.stdout());
        final ChangedFile matched = entries.isEmpty() ? null : entries.getFirst();

        if (matched != null && matched.untracked()) {
            return buildUntrackedDiff(wtPath, normalizedRelativePath, targetFile);
        }

        final GitCommandResult diffResult = gitCommandRunner.runChecked(
                wtPath,
                List.of("-c", "core.quotepath=false", "diff", "HEAD", "--", normalizedRelativePath),
                "Failed to compute diff for " + normalizedRelativePath
        );

        final String diffOutput = diffResult.stdout();
        final boolean binary = isBinaryDiffOutput(diffOutput);
        final FileChangeStatus status = matched != null ? matched.status() : FileChangeStatus.MODIFIED;
        return new GitDiffResult(normalizedRelativePath, status, diffOutput, binary);
    }

    public GitStatusInfo getGitInfo(final String worktreePath) {
        final Path wtPath = resolveWorktreePath(worktreePath);

        final String branchName = gitCommandRunner.runChecked(
                wtPath,
                List.of("rev-parse", "--abbrev-ref", "HEAD"),
                "Failed to determine current branch"
        ).stdout().trim();

        final boolean dirty = !getChangedFiles(worktreePath).isEmpty();

        int ahead = 0;
        int behind = 0;
        final GitCommandResult aheadBehind = gitCommandRunner.run(
                wtPath,
                List.of("rev-list", "--left-right", "--count", "@{upstream}...HEAD")
        );
        if (aheadBehind.isSuccess() && !aheadBehind.stdout().isBlank()) {
            final String[] parts = aheadBehind.stdout().trim().split("\\s+");
            if (parts.length == 2) {
                behind = parseIntSafe(parts[0]);
                ahead = parseIntSafe(parts[1]);
            }
        }

        final List<GitCommitInfo> recentCommits = new ArrayList<>();
        final GitCommandResult logResult = gitCommandRunner.run(
                wtPath,
                List.of("log", "-n", String.valueOf(MAX_RECENT_COMMITS), "--pretty=format:%H|%an|%aI|%s")
        );
        if (logResult.isSuccess() && !logResult.stdout().isBlank()) {
            for (final String line : logResult.stdout().split("\\R")) {
                if (line.isBlank()) {
                    continue;
                }
                final String[] fields = line.split("\\|", 4);
                if (fields.length == 4) {
                    recentCommits.add(new GitCommitInfo(
                            fields[0],
                            fields[1],
                            Instant.parse(fields[2]),
                            fields[3]
                    ));
                }
            }
        }

        return new GitStatusInfo(branchName, wtPath.toString(), dirty, ahead, behind, recentCommits);
    }

    public void removeWorktree(final String worktreePath, final boolean force) {
        if (worktreePath == null || worktreePath.isBlank()) {
            throw new WorkspaceException("INVALID_WORKSPACE_PATH", "worktreePath must not be blank");
        }
        final Path canonicalWt = gitCommandRunner.canonicalizePath(Path.of(worktreePath));
        final Path canonicalRoot = gitCommandRunner.canonicalizePath(workspaceRoot());
        if (!canonicalWt.startsWith(canonicalRoot)) {
            throw new WorkspaceException(
                    "INVALID_WORKSPACE_PATH",
                    "Worktree path is outside configured workspace root"
            );
        }
        if (!Files.exists(canonicalWt)) {
            log.debug("Worktree already absent, skipping removal: {}", canonicalWt);
            return;
        }

        final GitCommandResult statusResult = gitCommandRunner.runChecked(
                canonicalWt,
                List.of("status", "--porcelain=v1"),
                "Failed to check worktree cleanliness before removal"
        );
        if (!statusResult.stdout().isBlank() && !force) {
            throw new WorkspaceException("WORKTREE_DIRTY", "Worktree has uncommitted changes");
        }

        final String commonDirRaw = gitCommandRunner.runChecked(
                canonicalWt,
                List.of("rev-parse", "--git-common-dir"),
                "Failed to locate parent Git repository for worktree"
        ).stdout().trim();

        final Path commonGitDir = gitCommandRunner.canonicalizePath(canonicalWt.resolve(commonDirRaw));
        final Path parentRepoDir = ".git".equals(commonGitDir.getFileName().toString())
                ? commonGitDir.getParent()
                : commonGitDir;

        final ReentrantLock lock = repoLocks.computeIfAbsent(parentRepoDir.toString(), ignored -> new ReentrantLock());
        lock.lock();
        try {
            final List<String> removeArgs = force
                    ? List.of("worktree", "remove", "--force", canonicalWt.toString())
                    : List.of("worktree", "remove", canonicalWt.toString());
            gitCommandRunner.runChecked(
                    parentRepoDir,
                    removeArgs,
                    List.of(parentRepoDir),
                    "Failed to remove Git worktree"
            );
            log.info("Removed worktree at {} (force={})", canonicalWt, force);
        } finally {
            lock.unlock();
        }
    }

    private Path resolveBaseRepositoryPath(final RepositoryDocument repo) {
        if (repo.getLocalPath() != null && !repo.getLocalPath().isBlank()) {
            final Path canonicalRoot = gitCommandRunner.canonicalizePath(workspaceRoot());
            final Path localPath = gitCommandRunner.canonicalizePath(Path.of(repo.getLocalPath().trim()));
            if (!localPath.startsWith(canonicalRoot)) {
                throw new WorkspaceException(
                        "INVALID_REPOSITORY",
                        "Configured local repository path is outside configured workspace root"
                );
            }
            if (!Files.isDirectory(localPath)) {
                throw new WorkspaceException(
                        "INVALID_REPOSITORY",
                        "Configured local repository path does not exist: " + repo.getLocalPath()
                );
            }
            return localPath;
        }

        if (repo.getCloneUrl() != null && !repo.getCloneUrl().isBlank()) {
            final String validatedCloneUrl = RepositoryInputValidator.validateCloneUrl(repo.getCloneUrl());
            final Path reposDir = workspaceRoot().resolve("repos");
            ensureDirectoryExists(reposDir);
            final String repoFolder = sanitizeSegment(
                    repo.getId() != null && !repo.getId().isBlank() ? repo.getId() : "repo"
            );
            final Path targetDir = gitCommandRunner.canonicalizePath(reposDir.resolve(repoFolder));
            if (!Files.exists(targetDir)) {
                gitCommandRunner.runChecked(
                        reposDir,
                        List.of("clone", "--", validatedCloneUrl, targetDir.toString()),
                        "Failed to clone repository from " + validatedCloneUrl
                );
            } else {
                final GitCommandResult fetchResult = gitCommandRunner.run(
                        targetDir,
                        List.of("fetch", "--all", "--prune")
                );
                if (!fetchResult.isSuccess()) {
                    log.warn("Best-effort git fetch failed for {}: {}", targetDir, fetchResult.stderr());
                }
            }
            return targetDir;
        }

        throw new WorkspaceException(
                "INVALID_REPOSITORY",
                "Repository must configure either localPath or cloneUrl"
        );
    }

    private String resolveBaseBranch(
            final RepositoryDocument repo,
            final Path baseRepoPath,
            final List<Path> allowedRoots
    ) {
        if (repo.getDefaultBranch() != null && !repo.getDefaultBranch().isBlank()) {
            return RepositoryInputValidator.validateBranchName(repo.getDefaultBranch());
        }
        final GitCommandResult headBranch = gitCommandRunner.run(
                baseRepoPath,
                List.of("rev-parse", "--abbrev-ref", "HEAD"),
                allowedRoots
        );
        if (headBranch.isSuccess() && !headBranch.stdout().isBlank() && !"HEAD".equals(headBranch.stdout().trim())) {
            return RepositoryInputValidator.validateBranchName(headBranch.stdout().trim());
        }
        return "main";
    }

    private Path resolveWorktreePath(final String worktreePath) {
        if (worktreePath == null || worktreePath.isBlank()) {
            throw new WorkspaceException("INVALID_WORKSPACE_PATH", "worktreePath must not be blank");
        }
        return gitCommandRunner.canonicalizePath(Path.of(worktreePath));
    }

    private Path validateRelativeFilePath(final Path wtPath, final String filePath) {
        if (filePath == null || filePath.isBlank()) {
            throw new WorkspaceException("INVALID_FILE_PATH", "filePath must not be blank");
        }
        final Path resolved = wtPath.resolve(filePath).normalize();
        if (!resolved.startsWith(wtPath)) {
            throw new WorkspaceException("INVALID_FILE_PATH", "File path escapes worktree boundary");
        }
        if (Files.isSymbolicLink(resolved)) {
            throw new WorkspaceException("INVALID_FILE_PATH", "Symbolic links cannot be read directly: " + filePath);
        }
        final Path canonicalTarget = gitCommandRunner.canonicalizePath(resolved);
        if (!canonicalTarget.startsWith(wtPath)) {
            throw new WorkspaceException("INVALID_FILE_PATH", "File path escapes worktree boundary");
        }
        return resolved;
    }

    private List<ChangedFile> parsePorcelainStatus(final String stdout) {
        if (stdout == null || stdout.isEmpty()) {
            return List.of();
        }
        final List<ChangedFile> files = new ArrayList<>();
        for (final String line : stdout.split("\\R")) {
            if (line.length() < 4) {
                continue;
            }
            final char x = line.charAt(0);
            final char y = line.charAt(1);
            final String pathSpec = line.substring(3);

            if (x == '?' && y == '?') {
                files.add(new ChangedFile(stripQuotes(pathSpec), null, FileChangeStatus.ADDED, true));
            } else if (x == 'R' || y == 'R') {
                final String[] renameParts = pathSpec.split(" -> ", 2);
                if (renameParts.length == 2) {
                    files.add(new ChangedFile(
                            stripQuotes(renameParts[1]),
                            stripQuotes(renameParts[0]),
                            FileChangeStatus.RENAMED,
                            false
                    ));
                } else {
                    files.add(new ChangedFile(stripQuotes(pathSpec), null, FileChangeStatus.RENAMED, false));
                }
            } else if (x == 'A' || y == 'A') {
                files.add(new ChangedFile(stripQuotes(pathSpec), null, FileChangeStatus.ADDED, false));
            } else if (x == 'D' || y == 'D') {
                files.add(new ChangedFile(stripQuotes(pathSpec), null, FileChangeStatus.DELETED, false));
            } else {
                files.add(new ChangedFile(stripQuotes(pathSpec), null, FileChangeStatus.MODIFIED, false));
            }
        }
        return files;
    }

    private GitDiffResult buildUntrackedDiff(
            final Path wtPath,
            final String relativePath,
            final Path targetFile
    ) {
        if (Files.isSymbolicLink(targetFile)) {
            throw new WorkspaceException("INVALID_FILE_PATH", "Symbolic links cannot be read directly: " + relativePath);
        }
        final Path canonicalTarget = gitCommandRunner.canonicalizePath(targetFile);
        if (!canonicalTarget.startsWith(wtPath)) {
            throw new WorkspaceException("INVALID_FILE_PATH", "File path escapes worktree boundary");
        }
        if (!Files.isRegularFile(targetFile, LinkOption.NOFOLLOW_LINKS)) {
            return new GitDiffResult(relativePath, FileChangeStatus.ADDED, "", false);
        }
        try {
            final byte[] bytes = Files.readAllBytes(targetFile);
            if (containsNullByte(bytes)) {
                return new GitDiffResult(relativePath, FileChangeStatus.ADDED, "", true);
            }
            final String content = new String(bytes, StandardCharsets.UTF_8);
            final String[] lines = content.isEmpty() ? new String[0] : content.split("\\R", -1);
            final StringBuilder diff = new StringBuilder();
            diff.append("--- /dev/null\n");
            diff.append("+++ b/").append(relativePath).append('\n');
            diff.append("@@ -0,0 +1,").append(lines.length).append(" @@\n");
            for (final String line : lines) {
                diff.append('+').append(line).append('\n');
            }
            return new GitDiffResult(relativePath, FileChangeStatus.ADDED, diff.toString(), false);
        } catch (final IOException ex) {
            log.error("Failed to read untracked file for diff: {}", targetFile, ex);
            throw new WorkspaceException("FILE_READ_ERROR", "Failed to read file " + relativePath, ex);
        }
    }

    private boolean containsNullByte(final byte[] bytes) {
        final int limit = Math.min(bytes.length, BINARY_SNIFF_BYTES);
        for (int i = 0; i < limit; i++) {
            if (bytes[i] == 0) {
                return true;
            }
        }
        return false;
    }

    private boolean isBinaryDiffOutput(final String diffOutput) {
        if (diffOutput == null || diffOutput.isEmpty()) {
            return false;
        }
        return diffOutput.contains("Binary files ") && diffOutput.contains(" differ");
    }

    private String stripQuotes(final String value) {
        if (value.length() >= 2 && value.startsWith("\"") && value.endsWith("\"")) {
            return value.substring(1, value.length() - 1);
        }
        return value;
    }

    private String resolveLockKey(final RepositoryDocument repo) {
        if (repo.getId() != null && !repo.getId().isBlank()) {
            return repo.getId();
        }
        if (repo.getLocalPath() != null && !repo.getLocalPath().isBlank()) {
            return repo.getLocalPath();
        }
        return repo.getCloneUrl() != null ? repo.getCloneUrl() : "default";
    }

    private String sanitizeSegment(final String value) {
        final String sanitized = value.trim().replaceAll("[^a-zA-Z0-9._-]", "-");
        if (sanitized.isBlank() || ".".equals(sanitized) || "..".equals(sanitized)) {
            throw new WorkspaceException("INVALID_ARGUMENT", "Invalid path/branch segment: " + value);
        }
        return sanitized;
    }

    private Path workspaceRoot() {
        return Path.of(appProperties.workspace().root());
    }

    private void ensureDirectoryExists(final Path directory) {
        try {
            Files.createDirectories(directory);
        } catch (final IOException ex) {
            throw new WorkspaceException("WORKSPACE_IO_ERROR", "Failed to create directory: " + directory, ex);
        }
    }

    private int parseIntSafe(final String value) {
        try {
            return Integer.parseInt(value);
        } catch (final NumberFormatException ex) {
            return 0;
        }
    }
}
