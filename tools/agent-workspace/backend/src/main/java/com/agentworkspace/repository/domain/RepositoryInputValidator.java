package com.agentworkspace.repository.domain;

import com.agentworkspace.common.exception.WorkspaceException;
import java.io.IOException;
import java.nio.file.Files;
import java.nio.file.Path;
import java.util.List;
import java.util.regex.Pattern;

public final class RepositoryInputValidator {

    private static final Pattern SAFE_BRANCH_PATTERN = Pattern.compile("^[a-zA-Z0-9][a-zA-Z0-9._/-]{0,119}$");
    private static final List<String> ALLOWED_CLONE_URL_PREFIXES = List.of(
            "https://",
            "http://",
            "ssh://",
            "git@"
    );

    private RepositoryInputValidator() {
    }

    public static String validateCloneUrl(final String cloneUrl) {
        if (cloneUrl == null || cloneUrl.isBlank()) {
            throw new WorkspaceException("INVALID_REPOSITORY", "Clone URL must not be blank");
        }
        final String trimmed = cloneUrl.trim();
        if (trimmed.startsWith("-")) {
            throw new WorkspaceException("INVALID_REPOSITORY", "Clone URL must not start with '-'");
        }
        if (containsWhitespaceOrControl(trimmed)) {
            throw new WorkspaceException("INVALID_REPOSITORY", "Clone URL must not contain whitespace or control characters");
        }
        final boolean allowedScheme = ALLOWED_CLONE_URL_PREFIXES.stream()
                .anyMatch(prefix -> trimmed.startsWith(prefix) && trimmed.length() > prefix.length());
        if (!allowedScheme) {
            throw new WorkspaceException(
                    "INVALID_REPOSITORY",
                    "Clone URL must use an allowed scheme (https://, http://, ssh://, or git@)"
            );
        }
        return trimmed;
    }

    public static String validateBranchName(final String branchName) {
        if (branchName == null || branchName.isBlank()) {
            throw new WorkspaceException("INVALID_REPOSITORY", "Branch name must not be blank");
        }
        final String trimmed = branchName.trim();
        if (trimmed.startsWith("-")
                || !SAFE_BRANCH_PATTERN.matcher(trimmed).matches()
                || trimmed.contains("..")
                || trimmed.contains("//")
                || trimmed.contains("@{")
                || trimmed.endsWith("/")
                || trimmed.endsWith(".")
                || trimmed.endsWith(".lock")) {
            throw new WorkspaceException("INVALID_REPOSITORY", "Invalid Git branch name: " + branchName);
        }
        return trimmed;
    }

    public static Path validateLocalPathWithinRoot(final String localPath, final Path workspaceRoot) {
        if (localPath == null || localPath.isBlank()) {
            throw new WorkspaceException("INVALID_REPOSITORY", "Local path must not be blank");
        }
        final String trimmed = localPath.trim();
        if (trimmed.indexOf('\0') >= 0) {
            throw new WorkspaceException("INVALID_REPOSITORY", "Local path contains invalid characters");
        }
        final Path canonicalRoot = canonicalizeBestEffort(workspaceRoot);
        final Path canonicalLocal = canonicalizeBestEffort(Path.of(trimmed));
        if (!canonicalLocal.startsWith(canonicalRoot)) {
            throw new WorkspaceException(
                    "INVALID_REPOSITORY",
                    "Configured local repository path is outside configured workspace root"
            );
        }
        return canonicalLocal;
    }

    private static boolean containsWhitespaceOrControl(final String value) {
        for (int i = 0; i < value.length(); i++) {
            final char ch = value.charAt(i);
            if (ch <= 0x20 || ch == 0x7f || Character.isWhitespace(ch)) {
                return true;
            }
        }
        return false;
    }

    private static Path canonicalizeBestEffort(final Path path) {
        final Path normalized = path.toAbsolutePath().normalize();
        if (Files.exists(normalized)) {
            try {
                return normalized.toRealPath();
            } catch (final IOException ex) {
                throw new WorkspaceException("INVALID_REPOSITORY", "Unable to resolve path: " + path, ex);
            }
        }
        Path ancestor = normalized;
        final java.util.List<Path> trailing = new java.util.ArrayList<>();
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
            throw new WorkspaceException("INVALID_REPOSITORY", "Unable to resolve path: " + path, ex);
        }
    }
}
