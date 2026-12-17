package com.agentworkspace.agent.domain;

import com.agentworkspace.common.exception.WorkspaceException;
import java.util.Collections;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.Optional;
import java.util.Set;
import org.springframework.stereotype.Component;

@Component
public class AgentRegistry {

    private final Map<String, CodingAgentClient> clientsByProvider;

    public AgentRegistry(final List<CodingAgentClient> clients) {
        final Map<String, CodingAgentClient> map = new LinkedHashMap<>();
        if (clients != null) {
            for (final CodingAgentClient client : clients) {
                final String key = normalizeProvider(client.providerName());
                map.put(key, client);
            }
        }
        this.clientsByProvider = Collections.unmodifiableMap(map);
    }

    public Optional<CodingAgentClient> find(final String provider) {
        if (provider == null || provider.isBlank()) {
            return Optional.empty();
        }
        return Optional.ofNullable(clientsByProvider.get(normalizeProvider(provider)));
    }

    public CodingAgentClient getRequired(final String provider) {
        return find(provider).orElseThrow(() -> new WorkspaceException(
                "UNKNOWN_AGENT_PROVIDER",
                "Unsupported agent provider: " + provider + " (available: " + clientsByProvider.keySet() + ")"
        ));
    }

    public Set<String> availableProviders() {
        return clientsByProvider.keySet();
    }

    private String normalizeProvider(final String provider) {
        return provider.trim().toUpperCase(Locale.ROOT);
    }
}
