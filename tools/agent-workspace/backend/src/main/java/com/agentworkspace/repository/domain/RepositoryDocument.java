package com.agentworkspace.repository.domain;

import java.time.Instant;
import lombok.Getter;
import lombok.NoArgsConstructor;
import lombok.Setter;
import org.springframework.data.annotation.Id;
import org.springframework.data.mongodb.core.mapping.Document;

@Document(collection = "repositories")
@Getter
@Setter
@NoArgsConstructor
public class RepositoryDocument {

    @Id
    private String id;

    private String name;

    private String cloneUrl;

    private String localPath;

    private String defaultBranch;

    private String credentialRef;

    private Instant createdAt;

    private Instant updatedAt;
}
