package com.db.dbworld.app.appupdate.controller;

import com.db.dbworld.api.response.ApiResponse;
import com.db.dbworld.app.appupdate.model.AppDeviceRow;
import com.db.dbworld.app.appupdate.model.AppDeviceSummary;
import com.db.dbworld.app.appupdate.service.AppDeviceService;
import com.db.dbworld.app.appupdate.service.AppDeviceService.RemindResult;
import com.db.dbworld.app.appupdate.service.AppDeviceService.RemindScope;
import com.db.dbworld.app.appupdate.service.LiveRolloutService;
import com.db.dbworld.app.appupdate.service.LiveRolloutService.Rollout;
import com.db.dbworld.core.role.annotations.AdminAccess;
import jakarta.validation.Valid;
import jakarta.validation.constraints.Max;
import jakarta.validation.constraints.Min;
import jakarta.validation.constraints.NotNull;
import lombok.RequiredArgsConstructor;
import lombok.extern.log4j.Log4j2;
import org.springframework.http.HttpStatus;
import org.springframework.security.core.context.SecurityContextHolder;
import org.springframework.validation.annotation.Validated;
import org.springframework.web.bind.annotation.*;

import java.util.List;

/** Admin view of Android installs: version adoption, update reminders and live bundle rollout. */
@Log4j2
@Validated
@RestController
@RequestMapping("/api/admin/app-devices")
@RequiredArgsConstructor
public class AppDeviceAdminController {

    private final AppDeviceService deviceService;
    private final LiveRolloutService liveRollout;

    @GetMapping("/summary")
    @AdminAccess
    public ApiResponse<AppDeviceSummary> summary() {
        return ApiResponse.success(deviceService.summary());
    }

    @GetMapping
    @AdminAccess
    public ApiResponse<List<AppDeviceRow>> list() {
        return ApiResponse.success(deviceService.list());
    }

    @PostMapping("/remind")
    @AdminAccess
    public ApiResponse<RemindResult> remind(@Valid @RequestBody RemindRequest body) {
        if (body == null || body.scope() == null) {
            return ApiResponse.error(HttpStatus.BAD_REQUEST, "Choose who to remind", (RemindResult) null);
        }
        try {
            return ApiResponse.success(deviceService.remind(body.scope()));
        } catch (IllegalStateException e) {
            return ApiResponse.error(HttpStatus.CONFLICT, e.getMessage(), (RemindResult) null);
        }
    }

    @PutMapping("/rollout")
    @AdminAccess
    public ApiResponse<Rollout> rollout(@Valid @RequestBody RolloutRequest body) {
        try {
            return ApiResponse.success(liveRollout.update(body.percent(), body.paused(), currentUser()));
        } catch (IllegalArgumentException e) {
            log.warn("Live rollout update rejected: {}", e.getMessage());
            return ApiResponse.error(HttpStatus.BAD_REQUEST, e.getMessage(), (Rollout) null);
        }
    }

    public record RemindRequest(@NotNull RemindScope scope) {}

    public record RolloutRequest(@Min(0) @Max(100) Integer percent, Boolean paused) {}

    private static String currentUser() {
        var auth = SecurityContextHolder.getContext().getAuthentication();
        return (auth != null && auth.getName() != null) ? auth.getName() : "admin";
    }
}
