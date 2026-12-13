package com.db.dbworld.app.appupdate.controller;

import com.db.dbworld.api.response.ApiResponse;
import com.db.dbworld.app.appupdate.model.AppDeviceRow;
import com.db.dbworld.app.appupdate.model.AppDeviceSummary;
import com.db.dbworld.app.appupdate.model.AppDeviceDetail;
import com.db.dbworld.app.appupdate.model.AppDeviceDiagnostics;
import com.db.dbworld.app.appupdate.service.AppDeviceService;
import com.db.dbworld.app.appupdate.service.AppDeviceService.RemindResult;
import com.db.dbworld.app.appupdate.service.AppDeviceService.RemindScope;
import com.db.dbworld.app.appupdate.service.AppReleaseEventService;
import com.db.dbworld.app.appupdate.service.AppReleaseEventService.HistoryPage;
import com.db.dbworld.app.appupdate.service.LiveRolloutService;
import com.db.dbworld.app.appupdate.service.LiveRolloutService.Rollout;
import com.db.dbworld.app.appupdate.service.LiveRolloutService.Withdrawal;
import com.db.dbworld.core.role.annotations.AdminAccess;
import jakarta.validation.Valid;
import jakarta.validation.constraints.Max;
import jakarta.validation.constraints.Min;
import jakarta.validation.constraints.NotNull;
import lombok.RequiredArgsConstructor;
import lombok.extern.log4j.Log4j2;
import org.springframework.http.HttpStatus;
import org.springframework.http.ResponseEntity;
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
    private final AppReleaseEventService releaseEvents;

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

    @GetMapping("/diagnostics")
    @AdminAccess
    public ApiResponse<AppDeviceDiagnostics> diagnostics() {
        return ApiResponse.success(deviceService.diagnostics());
    }

    @GetMapping("/{installId}")
    @AdminAccess
    public ResponseEntity<ApiResponse<AppDeviceDetail>> detail(@PathVariable String installId) {
        try {
            return ResponseEntity.ok(ApiResponse.success(deviceService.detail(installId)));
        } catch (java.util.NoSuchElementException missing) {
            return ResponseEntity.status(HttpStatus.NOT_FOUND)
                    .body(ApiResponse.error(HttpStatus.NOT_FOUND, missing.getMessage(),
                            (AppDeviceDetail) null));
        }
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
            return ApiResponse.success(liveRollout.update(
                    body.percent(), body.paused(), currentUser(), body.reason()));
        } catch (IllegalArgumentException e) {
            log.warn("Live rollout update rejected: {}", e.getMessage());
            return ApiResponse.error(HttpStatus.BAD_REQUEST, e.getMessage(), (Rollout) null);
        }
    }

    @PostMapping("/live-bundle/withdraw")
    @AdminAccess
    public ApiResponse<Withdrawal> withdrawLiveBundle(
            @RequestBody(required = false) WithdrawalRequest body) {
        try {
            return ApiResponse.success(liveRollout.withdrawCurrent(
                    body == null ? null : body.bundleId(),
                    currentUser(),
                    body == null ? null : body.reason()));
        } catch (IllegalStateException e) {
            return ApiResponse.error(HttpStatus.CONFLICT, e.getMessage(), (Withdrawal) null);
        } catch (IllegalArgumentException e) {
            return ApiResponse.error(HttpStatus.BAD_REQUEST, e.getMessage(), (Withdrawal) null);
        }
    }

    @GetMapping("/live-bundle/withdrawal")
    @AdminAccess
    public ApiResponse<Withdrawal> currentWithdrawal() {
        return ApiResponse.success(liveRollout.currentWithdrawal());
    }

    @GetMapping("/history")
    @AdminAccess
    public ApiResponse<HistoryPage> history(
            @RequestParam(required = false) Long cursor,
            @RequestParam(defaultValue = "30") @Min(1) @Max(100) int limit) {
        return ApiResponse.success(releaseEvents.history(cursor, limit));
    }

    public record RemindRequest(@NotNull RemindScope scope) {}

    public record RolloutRequest(
            @Min(0) @Max(100) Integer percent,
            Boolean paused,
            String reason
    ) {}

    public record WithdrawalRequest(String bundleId, String reason) {}

    private static String currentUser() {
        var auth = SecurityContextHolder.getContext().getAuthentication();
        return (auth != null && auth.getName() != null) ? auth.getName() : "admin";
    }
}
