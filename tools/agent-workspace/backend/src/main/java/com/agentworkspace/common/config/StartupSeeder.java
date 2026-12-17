package com.agentworkspace.common.config;

import com.agentworkspace.settings.application.SettingsService;
import lombok.RequiredArgsConstructor;
import lombok.extern.slf4j.Slf4j;
import org.springframework.boot.ApplicationArguments;
import org.springframework.boot.ApplicationRunner;
import org.springframework.stereotype.Component;

@Slf4j
@Component
@RequiredArgsConstructor
public class StartupSeeder implements ApplicationRunner {

    private final SettingsService settingsService;

    @Override
    public void run(final ApplicationArguments args) {
        settingsService.ensureDefaultSettings();
        log.debug("Startup seeder verified default workspace settings");
    }
}
