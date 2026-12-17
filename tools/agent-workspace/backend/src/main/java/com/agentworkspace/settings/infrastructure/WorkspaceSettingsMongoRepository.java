package com.agentworkspace.settings.infrastructure;

import com.agentworkspace.settings.domain.WorkspaceSettingsDocument;
import org.springframework.data.mongodb.repository.MongoRepository;

public interface WorkspaceSettingsMongoRepository extends MongoRepository<WorkspaceSettingsDocument, String> {
}
