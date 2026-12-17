package com.agentworkspace.event.infrastructure;

import com.agentworkspace.event.domain.AgentEventDocument;
import java.util.List;
import org.springframework.data.domain.Pageable;
import org.springframework.data.mongodb.repository.MongoRepository;

public interface AgentEventMongoRepository extends MongoRepository<AgentEventDocument, String> {

    List<AgentEventDocument> findBySessionIdAndSequenceGreaterThanOrderBySequenceAsc(
            String sessionId,
            long afterSequence,
            Pageable pageable
    );

    List<AgentEventDocument> findBySessionIdOrderBySequenceAsc(String sessionId, Pageable pageable);
}
