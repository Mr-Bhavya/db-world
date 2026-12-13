package com.db.dbworld.app.appupdate.controller;

import com.db.dbworld.api.response.ApiResponse;
import com.db.dbworld.app.appupdate.service.AppReleasePolicyService;
import com.db.dbworld.app.appupdate.service.AppReleasePolicyService.ReleasePolicy;
import com.db.dbworld.core.role.annotations.AdminAccess;
import jakarta.validation.Valid;
import jakarta.validation.constraints.Positive;
import jakarta.validation.constraints.PositiveOrZero;
import lombok.RequiredArgsConstructor;
import org.springframework.http.HttpStatus;
import org.springframework.security.core.context.SecurityContextHolder;
import org.springframework.validation.annotation.Validated;
import org.springframework.web.bind.annotation.*;

import java.util.List;

@Validated
@RestController
@RequestMapping("/api/admin/app-releases/policies")
@RequiredArgsConstructor
public class AppReleasePolicyController {

    private final AppReleasePolicyService policies;

    @GetMapping
    @AdminAccess
    public ApiResponse<List<ReleasePolicy>> list() {
        return ApiResponse.success(policies.list());
    }

    @PutMapping("/{versionCode}")
    @AdminAccess
    public ApiResponse<ReleasePolicy> update(
            @PathVariable @Positive long versionCode,
            @Valid @RequestBody PolicyRequest body) {
        return mutate(() -> policies.update(
                versionCode, body.releaseAudience(), body.minSupportedCode(),
                currentUser(), body.reason()));
    }

    @PostMapping("/{versionCode}/promote")
    @AdminAccess
    public ApiResponse<ReleasePolicy> promote(
            @PathVariable @Positive long versionCode,
            @RequestBody(required = false) ReasonRequest body) {
        return mutate(() -> policies.promote(versionCode, currentUser(),
                body == null ? null : body.reason()));
    }

    @PostMapping("/{versionCode}/restrict")
    @AdminAccess
    public ApiResponse<ReleasePolicy> restrict(
            @PathVariable @Positive long versionCode,
            @RequestBody(required = false) ReasonRequest body) {
        return mutate(() -> policies.restrict(versionCode, currentUser(),
                body == null ? null : body.reason()));
    }

    @PostMapping("/{versionCode}/restore")
    @AdminAccess
    public ApiResponse<ReleasePolicy> restore(
            @PathVariable @Positive long versionCode,
            @RequestBody(required = false) ReasonRequest body) {
        return mutate(() -> policies.restore(versionCode, currentUser(),
                body == null ? null : body.reason()));
    }

    private static ApiResponse<ReleasePolicy> mutate(Mutation mutation) {
        try {
            return ApiResponse.success(mutation.run());
        } catch (IllegalArgumentException e) {
            return ApiResponse.error(HttpStatus.BAD_REQUEST, e.getMessage(), (ReleasePolicy) null);
        }
    }

    public record PolicyRequest(
            String releaseAudience,
            @PositiveOrZero Long minSupportedCode,
            String reason
    ) {}

    public record ReasonRequest(String reason) {}

    private static String currentUser() {
        var auth = SecurityContextHolder.getContext().getAuthentication();
        return auth != null && auth.getName() != null ? auth.getName() : "admin";
    }

    @FunctionalInterface
    private interface Mutation {
        ReleasePolicy run();
    }
}
