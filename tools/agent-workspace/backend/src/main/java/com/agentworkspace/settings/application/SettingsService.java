package com.agentworkspace.settings.application;

import com.agentworkspace.common.config.AppProperties;
import com.agentworkspace.common.exception.WorkspaceException;
import com.agentworkspace.settings.api.UpdateWorkspaceSettingsRequest;
import com.agentworkspace.settings.api.WorkspaceSettingsResponse;
import com.agentworkspace.settings.domain.WorkspaceSettingsDocument;
import com.agentworkspace.settings.infrastructure.WorkspaceSettingsMongoRepository;
import java.time.Instant;
import java.util.ArrayList;
import java.util.Collections;
import java.util.LinkedHashMap;
import java.util.LinkedHashSet;
import java.util.List;
import java.util.Map;
import java.util.Set;
import java.util.regex.Pattern;
import lombok.RequiredArgsConstructor;
import lombok.extern.slf4j.Slf4j;
import org.springframework.stereotype.Service;

@Slf4j
@Service
@RequiredArgsConstructor
public class SettingsService {

    private static final Pattern ENV_KEY_PATTERN = Pattern.compile("^[A-Z_][A-Z0-9_]{0,127}$");

    private final WorkspaceSettingsMongoRepository settingsRepository;
    private final AppProperties appProperties;

    public WorkspaceSettingsResponse getSettings() {
        final WorkspaceSettingsDocument doc = getOrCreateDefaultDocument();
        return WorkspaceSettingsResponse.from(doc);
    }

    public WorkspaceSettingsResponse updateSettings(final UpdateWorkspaceSettingsRequest request) {
        final WorkspaceSettingsDocument doc = getOrCreateDefaultDocument();

        doc.setDefaultRepositoryId(trimToNull(request.defaultRepositoryId()));
        doc.setDefaultProvider(request.defaultProvider().trim());
        doc.setCliExecutable(request.cliExecutable().trim());
        doc.setCliArgs(request.cliArgs() != null ? new ArrayList<>(request.cliArgs()) : new ArrayList<>());
        doc.setWorkspaceRoot(request.workspaceRoot().trim());
        doc.setMaxConcurrentSessions(request.maxConcurrentSessions());
        doc.setAutoStartOnInProgress(request.autoStartOnInProgress());

        final Map<String, String> existingSecrets = doc.getSecretEnvValues() != null
                ? new LinkedHashMap<>(doc.getSecretEnvValues())
                : new LinkedHashMap<>();

        if (request.removeSecretEnvNames() != null) {
            for (final String keyToRemove : request.removeSecretEnvNames()) {
                if (keyToRemove != null && !keyToRemove.isBlank()) {
                    existingSecrets.remove(keyToRemove.trim());
                }
            }
        }

        if (request.secretEnvValues() != null) {
            for (final Map.Entry<String, String> entry : request.secretEnvValues().entrySet()) {
                final String rawKey = entry.getKey();
                final String key = rawKey != null ? rawKey.trim() : "";
                if (!ENV_KEY_PATTERN.matcher(key).matches()) {
                    throw new WorkspaceException(
                            "INVALID_SECRET_KEY",
                            "Secret environment variable name must match [A-Z_][A-Z0-9_]*: " + key
                    );
                }
                final String value = entry.getValue();
                if (value != null && !value.isBlank()) {
                    existingSecrets.put(key, value);
                }
            }
        }

        doc.setSecretEnvValues(existingSecrets);
        doc.setSecretEnvNames(new LinkedHashSet<>(existingSecrets.keySet()));
        doc.setUpdatedAt(Instant.now());

        final WorkspaceSettingsDocument saved = settingsRepository.save(doc);
        log.info(
                "Updated workspace settings: provider={}, maxConcurrentSessions={}, secretCount={}",
                saved.getDefaultProvider(),
                saved.getMaxConcurrentSessions(),
                saved.getSecretEnvNames().size()
        );
        return WorkspaceSettingsResponse.from(saved);
    }

    /**
     * Internal-only accessor for passing configured secret env vars to agent processes.
     * Never expose this map via HTTP endpoints or logs.
     */
    public Map<String, String> resolveSecretEnvMap() {
        final WorkspaceSettingsDocument doc = getOrCreateDefaultDocument();
        final Map<String, String> values = doc.getSecretEnvValues();
        if (values == null || values.isEmpty()) {
            return Map.of();
        }
        return Collections.unmodifiableMap(new LinkedHashMap<>(values));
    }

    public WorkspaceSettingsDocument ensureDefaultSettings() {
        return getOrCreateDefaultDocument();
    }

    private WorkspaceSettingsDocument getOrCreateDefaultDocument() {
        return settingsRepository.findById(WorkspaceSettingsDocument.DEFAULT_ID)
                .orElseGet(this::createDefaultDocument);
    }

    private WorkspaceSettingsDocument createDefaultDocument() {
        final WorkspaceSettingsDocument defaults = new WorkspaceSettingsDocument();
        defaults.setId(WorkspaceSettingsDocument.DEFAULT_ID);
        defaults.setDefaultProvider(appProperties.agent().provider());
        defaults.setCliExecutable("agy");
        defaults.setCliArgs(new ArrayList<>(List.of("acp", "--stdio")));
        defaults.setWorkspaceRoot(appProperties.workspace().root());
        defaults.setMaxConcurrentSessions(3);
        defaults.setAutoStartOnInProgress(true);
        defaults.setSecretEnvNames(new LinkedHashSet<>(Set.of()));
        defaults.setSecretEnvValues(new LinkedHashMap<>());
        defaults.setUpdatedAt(Instant.now());
        final WorkspaceSettingsDocument saved = settingsRepository.save(defaults);
        log.info("Seeded default workspace settings (provider={}, workspaceRoot={})",
                saved.getDefaultProvider(), saved.getWorkspaceRoot());
        return saved;
    }

    private String trimToNull(final String value) {
        if (value == null || value.isBlank()) {
            return null;
        }
        return value.trim();
    }
}
