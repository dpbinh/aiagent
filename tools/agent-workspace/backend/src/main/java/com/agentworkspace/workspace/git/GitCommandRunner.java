package com.agentworkspace.workspace.git;

import com.agentworkspace.common.config.AppProperties;
import com.agentworkspace.common.exception.WorkspaceException;
import java.io.IOException;
import java.io.InputStream;
import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.nio.file.Path;
import java.time.Duration;
import java.util.ArrayList;
import java.util.Collection;
import java.util.List;
import java.util.concurrent.ExecutionException;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.concurrent.Future;
import java.util.concurrent.TimeUnit;
import lombok.RequiredArgsConstructor;
import lombok.extern.slf4j.Slf4j;
import org.springframework.stereotype.Component;

@Slf4j
@Component
@RequiredArgsConstructor
public class GitCommandRunner {

    public static final Duration DEFAULT_TIMEOUT = Duration.ofSeconds(30);

    private final AppProperties appProperties;

    public GitCommandResult run(final Path workingDir, final List<String> gitArgs) {
        return run(workingDir, gitArgs, DEFAULT_TIMEOUT, List.of());
    }

    public GitCommandResult run(
            final Path workingDir,
            final List<String> gitArgs,
            final Collection<Path> additionalAllowedRoots
    ) {
        return run(workingDir, gitArgs, DEFAULT_TIMEOUT, additionalAllowedRoots);
    }

    public GitCommandResult run(
            final Path workingDir,
            final List<String> gitArgs,
            final Duration timeout,
            final Collection<Path> additionalAllowedRoots
    ) {
        validateArgs(gitArgs);
        final Path canonicalWorkingDir = validateAndCanonicalizeWorkingDir(workingDir, additionalAllowedRoots);
        final Duration effectiveTimeout = (timeout != null && !timeout.isNegative() && !timeout.isZero())
                ? timeout
                : DEFAULT_TIMEOUT;

        final List<String> command = new ArrayList<>(gitArgs.size() + 1);
        command.add("git");
        command.addAll(gitArgs);

        final ProcessBuilder processBuilder = new ProcessBuilder(command);
        processBuilder.directory(canonicalWorkingDir.toFile());
        processBuilder.environment().put("GIT_TERMINAL_PROMPT", "0");

        final Process process;
        try {
            process = processBuilder.start();
        } catch (final IOException ex) {
            log.error("Failed to start git command {} in {}", command, canonicalWorkingDir, ex);
            throw new WorkspaceException("GIT_EXECUTION_ERROR", "Failed to execute git command", ex);
        }

        try (ExecutorService executor = Executors.newVirtualThreadPerTaskExecutor()) {
            final Future<String> stdoutFuture = executor.submit(() -> readStream(process.getInputStream()));
            final Future<String> stderrFuture = executor.submit(() -> readStream(process.getErrorStream()));

            final boolean finished = process.waitFor(effectiveTimeout.toMillis(), TimeUnit.MILLISECONDS);
            if (!finished) {
                process.destroyForcibly();
                process.waitFor(5, TimeUnit.SECONDS);
                log.error("Git command timed out after {}s: {} in {}",
                        effectiveTimeout.toSeconds(), command, canonicalWorkingDir);
                throw new WorkspaceException(
                        "GIT_TIMEOUT",
                        "Git command timed out after " + effectiveTimeout.toSeconds() + " seconds"
                );
            }

            final int exitCode = process.exitValue();
            final String stdout = stdoutFuture.get();
            final String stderr = stderrFuture.get();
            return new GitCommandResult(exitCode, stdout, stderr);
        } catch (final InterruptedException ex) {
            Thread.currentThread().interrupt();
            process.destroyForcibly();
            log.error("Git command interrupted: {} in {}", command, canonicalWorkingDir, ex);
            throw new WorkspaceException("GIT_INTERRUPTED", "Git command was interrupted", ex);
        } catch (final ExecutionException ex) {
            process.destroyForcibly();
            log.error("Failed reading git command output: {} in {}", command, canonicalWorkingDir, ex.getCause());
            throw new WorkspaceException("GIT_IO_ERROR", "Failed to read git command output", ex.getCause());
        }
    }

    public GitCommandResult runChecked(
            final Path workingDir,
            final List<String> gitArgs,
            final String failureMessage
    ) {
        return runChecked(workingDir, gitArgs, DEFAULT_TIMEOUT, List.of(), failureMessage);
    }

    public GitCommandResult runChecked(
            final Path workingDir,
            final List<String> gitArgs,
            final Collection<Path> additionalAllowedRoots,
            final String failureMessage
    ) {
        return runChecked(workingDir, gitArgs, DEFAULT_TIMEOUT, additionalAllowedRoots, failureMessage);
    }

    public GitCommandResult runChecked(
            final Path workingDir,
            final List<String> gitArgs,
            final Duration timeout,
            final Collection<Path> additionalAllowedRoots,
            final String failureMessage
    ) {
        final GitCommandResult result = run(workingDir, gitArgs, timeout, additionalAllowedRoots);
        if (!result.isSuccess()) {
            log.error("Git command failed (exit={}): git {} in {} | stderr={}",
                    result.exitCode(), gitArgs, workingDir, result.stderr());
            final String message = (failureMessage != null && !failureMessage.isBlank())
                    ? failureMessage
                    : "Git operation failed";
            throw new WorkspaceException("GIT_COMMAND_FAILED", message);
        }
        return result;
    }

    public Path canonicalizePath(final Path path) {
        if (path == null) {
            throw new WorkspaceException("INVALID_WORKSPACE_PATH", "Path must not be null");
        }
        final Path normalized = path.toAbsolutePath().normalize();
        if (Files.exists(normalized)) {
            try {
                return normalized.toRealPath();
            } catch (final IOException ex) {
                throw new WorkspaceException("INVALID_WORKSPACE_PATH", "Unable to resolve path: " + path, ex);
            }
        }
        Path ancestor = normalized;
        final List<Path> trailing = new ArrayList<>();
        while (ancestor != null && !Files.exists(ancestor)) {
            if (ancestor.getFileName() != null) {
                trailing.addFirst(ancestor.getFileName());
            }
            ancestor = ancestor.getParent();
        }
        if (ancestor == null) {
            return normalized;
        }
        try {
            Path resolved = ancestor.toRealPath();
            for (final Path part : trailing) {
                resolved = resolved.resolve(part);
            }
            return resolved.normalize();
        } catch (final IOException ex) {
            throw new WorkspaceException("INVALID_WORKSPACE_PATH", "Unable to resolve path: " + path, ex);
        }
    }

    private void validateArgs(final List<String> gitArgs) {
        if (gitArgs == null || gitArgs.isEmpty()) {
            throw new WorkspaceException("INVALID_GIT_COMMAND", "Git command arguments must not be empty");
        }
        for (final String arg : gitArgs) {
            if (arg == null || arg.indexOf('\0') >= 0) {
                throw new WorkspaceException("INVALID_GIT_COMMAND", "Git command contains invalid argument");
            }
        }
    }

    private Path validateAndCanonicalizeWorkingDir(
            final Path workingDir,
            final Collection<Path> additionalAllowedRoots
    ) {
        if (workingDir == null) {
            throw new WorkspaceException("INVALID_WORKSPACE_PATH", "Working directory must not be null");
        }
        final Path canonicalDir = canonicalizePath(workingDir);
        if (!Files.isDirectory(canonicalDir)) {
            throw new WorkspaceException("INVALID_WORKSPACE_PATH", "Working directory does not exist");
        }

        final List<Path> allowedRoots = new ArrayList<>();
        allowedRoots.add(canonicalizePath(Path.of(appProperties.workspace().root())));
        if (additionalAllowedRoots != null) {
            for (final Path extraRoot : additionalAllowedRoots) {
                if (extraRoot != null) {
                    allowedRoots.add(canonicalizePath(extraRoot));
                }
            }
        }

        final boolean permitted = allowedRoots.stream().anyMatch(canonicalDir::startsWith);
        if (!permitted) {
            log.warn("Rejected git working directory outside allowed roots: {}", canonicalDir);
            throw new WorkspaceException(
                    "INVALID_WORKSPACE_PATH",
                    "Working directory is outside the configured workspace root"
            );
        }
        return canonicalDir;
    }

    private String readStream(final InputStream inputStream) throws IOException {
        try (InputStream stream = inputStream) {
            return new String(stream.readAllBytes(), StandardCharsets.UTF_8);
        }
    }
}
