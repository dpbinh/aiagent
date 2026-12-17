package com.agentworkspace.repository.infrastructure;

import com.agentworkspace.repository.domain.RepositoryDocument;
import java.util.List;
import org.springframework.data.mongodb.repository.MongoRepository;

public interface RepositoryMongoRepository extends MongoRepository<RepositoryDocument, String> {

    List<RepositoryDocument> findAllByOrderByCreatedAtAsc();
}
