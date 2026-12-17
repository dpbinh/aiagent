package com.agentworkspace.task.infrastructure;

import com.agentworkspace.task.domain.IdempotencyKeyDocument;
import org.springframework.data.mongodb.repository.MongoRepository;

public interface IdempotencyKeyMongoRepository extends MongoRepository<IdempotencyKeyDocument, String> {
}
