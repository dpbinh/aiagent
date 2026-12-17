package com.agentworkspace.event.realtime;

import com.agentworkspace.common.config.AppProperties;
import lombok.RequiredArgsConstructor;
import org.springframework.context.annotation.Configuration;
import org.springframework.web.socket.config.annotation.EnableWebSocket;
import org.springframework.web.socket.config.annotation.WebSocketConfigurer;
import org.springframework.web.socket.config.annotation.WebSocketHandlerRegistry;

@Configuration
@EnableWebSocket
@RequiredArgsConstructor
public class WebSocketConfig implements WebSocketConfigurer {

    private final RealtimeGateway realtimeGateway;
    private final AppProperties appProperties;

    @Override
    public void registerWebSocketHandlers(final WebSocketHandlerRegistry registry) {
        final String[] origins = appProperties.cors().allowedOrigins().toArray(String[]::new);
        registry.addHandler(realtimeGateway, "/ws/workspaces/*", "/ws/sessions/*")
                .setAllowedOrigins(origins);
    }
}
