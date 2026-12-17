package com.agentworkspace.common.counter;

import lombok.RequiredArgsConstructor;
import org.springframework.data.mongodb.core.FindAndModifyOptions;
import org.springframework.data.mongodb.core.MongoTemplate;
import org.springframework.data.mongodb.core.query.Criteria;
import org.springframework.data.mongodb.core.query.Query;
import org.springframework.data.mongodb.core.query.Update;
import org.springframework.stereotype.Service;

@Service
@RequiredArgsConstructor
public class SequenceCounterService {

    public static final String TASK_KEY_COUNTER_ID = "task_key";
    public static final long TASK_KEY_OFFSET = 100L;
    private static final String SESSION_SEQ_PREFIX = "session_seq:";

    private final MongoTemplate mongoTemplate;

    public String nextTaskKey() {
        final long nextSeq = increment(TASK_KEY_COUNTER_ID);
        return "TASK-" + (TASK_KEY_OFFSET + nextSeq);
    }

    public long nextEventSequence(final String sessionId) {
        if (sessionId == null || sessionId.isBlank()) {
            throw new IllegalArgumentException("sessionId must not be blank");
        }
        return increment(SESSION_SEQ_PREFIX + sessionId);
    }

    private long increment(final String counterId) {
        final Query query = Query.query(Criteria.where("_id").is(counterId));
        final Update update = new Update().inc("seq", 1L);
        final FindAndModifyOptions options = FindAndModifyOptions.options()
                .returnNew(true)
                .upsert(true);
        final CounterDocument counter = mongoTemplate.findAndModify(query, update, options, CounterDocument.class);
        if (counter == null) {
            throw new IllegalStateException("Failed to increment MongoDB counter: " + counterId);
        }
        return counter.getSeq();
    }
}
