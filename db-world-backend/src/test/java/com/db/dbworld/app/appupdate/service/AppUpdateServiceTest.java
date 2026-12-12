package com.db.dbworld.app.appupdate.service;

import org.junit.jupiter.api.Test;

import java.net.URI;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

class AppUpdateServiceTest {

    @Test
    void resolvesTheSameRelativeApkNameAgainstCdnOrGithubManifest() throws Exception {
        assertThat(AppUpdateService.resolveApkUrl(
                "https://cdn.db-world.in/android/version.json", "db-world-3.0.57.apk"))
                .isEqualTo(URI.create("https://cdn.db-world.in/android/db-world-3.0.57.apk"));
        assertThat(AppUpdateService.resolveApkUrl(
                "https://github.com/Mr-Bhavya/db-world/releases/latest/download/version.json",
                "db-world-3.0.57.apk"))
                .isEqualTo(URI.create(
                        "https://github.com/Mr-Bhavya/db-world/releases/latest/download/db-world-3.0.57.apk"));
        assertThat(AppUpdateService.resolveApkUrl(
                "https://github.com/Mr-Bhavya/db-world/releases/latest/download/version.json",
                "https://github.com/Mr-Bhavya/db-world/releases/download/v3.0.56/db-world-3.0.56.apk"))
                .isEqualTo(URI.create(
                        "https://github.com/Mr-Bhavya/db-world/releases/download/v3.0.56/db-world-3.0.56.apk"));
    }

    @Test
    void rejectsAnExternalOrNestedApkReference() {
        assertThatThrownBy(() -> AppUpdateService.resolveApkUrl(
                "https://cdn.db-world.in/android/version.json",
                "https://example.com/db-world.apk"))
                .isInstanceOf(java.io.IOException.class);
        assertThatThrownBy(() -> AppUpdateService.resolveApkUrl(
                "https://cdn.db-world.in/android/version.json", "../db-world.apk"))
                .isInstanceOf(java.io.IOException.class);
    }
}
