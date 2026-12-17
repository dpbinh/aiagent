package com.agentworkspace.settings.api;

import com.agentworkspace.settings.application.SettingsService;
import jakarta.validation.Valid;
import lombok.RequiredArgsConstructor;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PutMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;

@RestController
@RequestMapping("/api/settings")
@RequiredArgsConstructor
public class SettingsController {

    private final SettingsService settingsService;

    @GetMapping
    public WorkspaceSettingsResponse getSettings() {
        return settingsService.getSettings();
    }

    @PutMapping
    public WorkspaceSettingsResponse updateSettings(@Valid @RequestBody final UpdateWorkspaceSettingsRequest request) {
        return settingsService.updateSettings(request);
    }
}
