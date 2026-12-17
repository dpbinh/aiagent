package com.agentworkspace;

import com.agentworkspace.common.config.AppProperties;
import org.springframework.boot.SpringApplication;
import org.springframework.boot.autoconfigure.SpringBootApplication;
import org.springframework.boot.context.properties.EnableConfigurationProperties;

@SpringBootApplication
@EnableConfigurationProperties(AppProperties.class)
public class AgentWorkspaceApplication {

    public static void main(final String[] args) {
        SpringApplication.run(AgentWorkspaceApplication.class, args);
    }
}
