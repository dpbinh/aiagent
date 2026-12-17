package com.agentworkspace.common.config;

import java.util.List;
import org.springframework.boot.context.properties.ConfigurationProperties;

@ConfigurationProperties(prefix = "app")
public record AppProperties(
        WorkspaceProperties workspace,
        SandboxProperties sandbox,
        AgentProperties agent,
        CorsProperties cors
) {
    public AppProperties {
        workspace = workspace != null ? workspace : new WorkspaceProperties("/workspaces");
        sandbox = sandbox != null ? sandbox : new SandboxProperties("http://localhost:7070", "ws://localhost:7070");
        agent = agent != null ? agent : new AgentProperties("ANTIGRAVITY");
        cors = cors != null ? cors : new CorsProperties(List.of("http://localhost:5173"));
    }

    public record WorkspaceProperties(String root) {
        public WorkspaceProperties {
            root = (root != null && !root.isBlank()) ? root : "/workspaces";
        }
    }

    public record SandboxProperties(String httpUrl, String wsUrl) {
        public SandboxProperties {
            httpUrl = (httpUrl != null && !httpUrl.isBlank()) ? httpUrl : "http://localhost:7070";
            wsUrl = (wsUrl != null && !wsUrl.isBlank()) ? wsUrl : "ws://localhost:7070";
        }
    }

    public record AgentProperties(String provider) {
        public AgentProperties {
            provider = (provider != null && !provider.isBlank()) ? provider : "ANTIGRAVITY";
        }
    }

    public record CorsProperties(List<String> allowedOrigins) {
        public CorsProperties {
            allowedOrigins = allowedOrigins != null ? List.copyOf(allowedOrigins) : List.of("http://localhost:5173");
        }
    }
}
