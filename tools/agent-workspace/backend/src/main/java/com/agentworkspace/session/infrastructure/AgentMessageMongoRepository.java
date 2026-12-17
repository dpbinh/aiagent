package com.agentworkspace.session.infrastructure;

import com.agentworkspace.session.domain.AgentMessageDocument;
import java.util.List;
import java.util.Optional;
import org.springframework.data.mongodb.repository.MongoRepository;

public interface AgentMessageMongoRepository extends MongoRepository<AgentMessageDocument, String> {

    List<AgentMessageDocument> findBySessionIdOrderByCreatedAtAsc(String sessionId);

    Optional<AgentMessageDocument> findBySessionIdAndExternalMessageId(String sessionId, String externalMessageId);
}
