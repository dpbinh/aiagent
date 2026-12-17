package com.agentworkspace.common.counter;

import lombok.Getter;
import lombok.NoArgsConstructor;
import lombok.Setter;
import org.springframework.data.annotation.Id;
import org.springframework.data.mongodb.core.mapping.Document;

@Document(collection = "counters")
@Getter
@Setter
@NoArgsConstructor
public class CounterDocument {

    @Id
    private String id;

    private long seq;

    public CounterDocument(final String id, final long seq) {
        this.id = id;
        this.seq = seq;
    }
}
