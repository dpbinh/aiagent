package com.agentworkspace.task.infrastructure;

import com.agentworkspace.task.domain.TaskDocument;
import com.agentworkspace.task.domain.TaskStatus;
import java.util.List;
import java.util.Optional;
import org.springframework.data.mongodb.repository.MongoRepository;

public interface TaskMongoRepository extends MongoRepository<TaskDocument, String> {

    List<TaskDocument> findByBoardIdOrderByStatusAscOrderAsc(String boardId);

    List<TaskDocument> findByBoardIdAndStatusOrderByOrderAsc(String boardId, TaskStatus status);

    Optional<TaskDocument> findByTaskKey(String taskKey);

    long countByBoardIdAndStatus(String boardId, TaskStatus status);
}
