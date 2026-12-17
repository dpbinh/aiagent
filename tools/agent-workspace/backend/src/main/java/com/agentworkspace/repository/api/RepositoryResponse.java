package com.agentworkspace.repository.api;

import com.agentworkspace.repository.domain.RepositoryDocument;
import java.time.Instant;

public record RepositoryResponse(
        String id,
        String name,
        String cloneUrl,
        String localPath,
        String defaultBranch,
        String credentialRef,
        Instant createdAt,
        Instant updatedAt
) {
    public static RepositoryResponse from(final RepositoryDocument doc) {
        return new RepositoryResponse(
                doc.getId(),
                doc.getName(),
                doc.getCloneUrl(),
                doc.getLocalPath(),
                doc.getDefaultBranch(),
                doc.getCredentialRef(),
                doc.getCreatedAt(),
                doc.getUpdatedAt()
        );
    }
}
