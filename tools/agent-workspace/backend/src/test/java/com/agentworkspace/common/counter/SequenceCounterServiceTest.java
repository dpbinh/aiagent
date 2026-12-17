package com.agentworkspace.common.counter;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.eq;
import static org.mockito.Mockito.when;

import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.extension.ExtendWith;
import org.mockito.Mock;
import org.mockito.junit.jupiter.MockitoExtension;
import org.springframework.data.mongodb.core.FindAndModifyOptions;
import org.springframework.data.mongodb.core.MongoTemplate;
import org.springframework.data.mongodb.core.query.Query;
import org.springframework.data.mongodb.core.query.Update;

@ExtendWith(MockitoExtension.class)
class SequenceCounterServiceTest {

    @Mock
    private MongoTemplate mongoTemplate;

    private SequenceCounterService sequenceCounterService;

    @BeforeEach
    void setUp() {
        sequenceCounterService = new SequenceCounterService(mongoTemplate);
    }

    @Test
    void shouldGenerateSequentialTaskKeysStartingFrom101() {
        when(mongoTemplate.findAndModify(
                any(Query.class),
                any(Update.class),
                any(FindAndModifyOptions.class),
                eq(CounterDocument.class)
        )).thenReturn(
                new CounterDocument("task_key", 1L),
                new CounterDocument("task_key", 2L)
        );

        assertThat(sequenceCounterService.nextTaskKey()).isEqualTo("TASK-101");
        assertThat(sequenceCounterService.nextTaskKey()).isEqualTo("TASK-102");
    }

    @Test
    void shouldGenerateMonotonicSessionEventSequence() {
        when(mongoTemplate.findAndModify(
                any(Query.class),
                any(Update.class),
                any(FindAndModifyOptions.class),
                eq(CounterDocument.class)
        )).thenReturn(
                new CounterDocument("session_seq:sess-1", 1L),
                new CounterDocument("session_seq:sess-1", 2L)
        );

        assertThat(sequenceCounterService.nextEventSequence("sess-1")).isEqualTo(1L);
        assertThat(sequenceCounterService.nextEventSequence("sess-1")).isEqualTo(2L);
    }

    @Test
    void shouldRejectBlankSessionId() {
        assertThatThrownBy(() -> sequenceCounterService.nextEventSequence("  "))
                .isInstanceOf(IllegalArgumentException.class);
    }
}
