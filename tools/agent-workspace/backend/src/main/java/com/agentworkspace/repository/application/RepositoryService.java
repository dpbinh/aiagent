package com.agentworkspace.repository.application;

import com.agentworkspace.common.config.AppProperties;
import com.agentworkspace.common.exception.ResourceNotFoundException;
import com.agentworkspace.common.exception.WorkspaceException;
import com.agentworkspace.repository.api.CreateRepositoryRequest;
import com.agentworkspace.repository.api.RepositoryResponse;
import com.agentworkspace.repository.api.UpdateRepositoryRequest;
import com.agentworkspace.repository.domain.RepositoryDocument;
import com.agentworkspace.repository.domain.RepositoryInputValidator;
import com.agentworkspace.repository.infrastructure.RepositoryMongoRepository;
import java.nio.file.Path;
import java.time.Instant;
import java.util.List;
import java.util.UUID;
import lombok.RequiredArgsConstructor;
import lombok.extern.slf4j.Slf4j;
import org.springframework.stereotype.Service;

@Slf4j
@Service
@RequiredArgsConstructor
public class RepositoryService {

    private final RepositoryMongoRepository repositoryMongoRepository;
    private final AppProperties appProperties;

    public List<RepositoryResponse> listRepositories() {
        final List<RepositoryDocument> docs = repositoryMongoRepository.findAllByOrderByCreatedAtAsc();
        if (docs.isEmpty()) {
            return List.of();
        }
        return docs.stream().map(RepositoryResponse::from).toList();
    }

    public RepositoryResponse getRepository(final String id) {
        final RepositoryDocument doc = findByIdOrThrow(id);
        return RepositoryResponse.from(doc);
    }

    public RepositoryDocument findByIdOrThrow(final String id) {
        return repositoryMongoRepository.findById(id)
                .orElseThrow(() -> new ResourceNotFoundException("Repository", id));
    }

    public RepositoryResponse createRepository(final CreateRepositoryRequest request) {
        final String validatedCloneUrl = trimToNull(request.cloneUrl());
        final String validatedLocalPath = trimToNull(request.localPath());
        validateLocation(validatedCloneUrl, validatedLocalPath);
        final String validatedBranch = RepositoryInputValidator.validateBranchName(request.defaultBranch());

        final Instant now = Instant.now();
        final RepositoryDocument doc = new RepositoryDocument();
        doc.setId(UUID.randomUUID().toString());
        doc.setName(request.name().trim());
        doc.setCloneUrl(validatedCloneUrl);
        doc.setLocalPath(validatedLocalPath);
        doc.setDefaultBranch(validatedBranch);
        doc.setCredentialRef(trimToNull(request.credentialRef()));
        doc.setCreatedAt(now);
        doc.setUpdatedAt(now);

        final RepositoryDocument saved = repositoryMongoRepository.save(doc);
        log.info("Created repository {} ({})", saved.getId(), saved.getName());
        return RepositoryResponse.from(saved);
    }

    public RepositoryResponse updateRepository(final String id, final UpdateRepositoryRequest request) {
        final RepositoryDocument doc = findByIdOrThrow(id);

        if (request.name() != null) {
            if (request.name().isBlank()) {
                throw new WorkspaceException("INVALID_REPOSITORY", "Repository name must not be blank");
            }
            doc.setName(request.name().trim());
        }
        if (request.cloneUrl() != null) {
            doc.setCloneUrl(trimToNull(request.cloneUrl()));
        }
        if (request.localPath() != null) {
            doc.setLocalPath(trimToNull(request.localPath()));
        }
        if (request.defaultBranch() != null) {
            doc.setDefaultBranch(RepositoryInputValidator.validateBranchName(request.defaultBranch()));
        }
        if (request.credentialRef() != null) {
            doc.setCredentialRef(trimToNull(request.credentialRef()));
        }

        validateLocation(doc.getCloneUrl(), doc.getLocalPath());
        doc.setUpdatedAt(Instant.now());

        final RepositoryDocument saved = repositoryMongoRepository.save(doc);
        log.info("Updated repository {} ({})", saved.getId(), saved.getName());
        return RepositoryResponse.from(saved);
    }

    public void deleteRepository(final String id) {
        final RepositoryDocument doc = findByIdOrThrow(id);
        repositoryMongoRepository.delete(doc);
        log.info("Deleted repository {} ({})", doc.getId(), doc.getName());
    }

    private void validateLocation(final String cloneUrl, final String localPath) {
        final boolean hasCloneUrl = cloneUrl != null && !cloneUrl.isBlank();
        final boolean hasLocalPath = localPath != null && !localPath.isBlank();
        if (!hasCloneUrl && !hasLocalPath) {
            throw new WorkspaceException("INVALID_REPOSITORY", "Either cloneUrl or localPath must be provided");
        }
        if (hasCloneUrl) {
            RepositoryInputValidator.validateCloneUrl(cloneUrl);
        }
        if (hasLocalPath) {
            RepositoryInputValidator.validateLocalPathWithinRoot(
                    localPath,
                    Path.of(appProperties.workspace().root())
            );
        }
    }

    private String trimToNull(final String value) {
        if (value == null || value.isBlank()) {
            return null;
        }
        return value.trim();
    }
}
