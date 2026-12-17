package com.agentworkspace.session.domain;

import com.agentworkspace.agent.domain.PermissionRequest;
import java.time.Instant;
import java.util.ArrayList;
import java.util.List;
import lombok.Getter;
import lombok.NoArgsConstructor;
import lombok.Setter;

@Getter
@Setter
@NoArgsConstructor
public class PermissionRecord {

    private String requestId;
    private String title;
    private String description;
    private String toolName;
    private List<PermissionRequest.PermissionOption> options = new ArrayList<>();
    private String status = "PENDING"; // PENDING, APPROVED, DENIED
    private String decision;
    private String selectedOptionId;
    private String note;
    private Instant requestedAt;
    private Instant resolvedAt;

    public boolean isPending() {
        return "PENDING".equalsIgnoreCase(status);
    }
}
