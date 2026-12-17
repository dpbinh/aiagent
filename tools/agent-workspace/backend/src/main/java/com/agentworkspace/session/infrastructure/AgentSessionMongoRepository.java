package com.agentworkspace.session.infrastructure;

import com.agentworkspace.session.domain.AgentSessionDocument;
import com.agentworkspace.session.domain.SessionStatus;
import java.util.Collection;
import java.util.List;
import org.springframework.data.mongodb.repository.MongoRepository;

public interface AgentSessionMongoRepository extends MongoRepository<AgentSessionDocument, String> {

    List<AgentSessionDocument> findByTaskIdOrderByStartedAtDesc(String taskId);

    List<AgentSessionDocument> findByStatusIn(Collection<SessionStatus> statuses);

    long countByStatusIn(Collection<SessionStatus> statuses);
}
