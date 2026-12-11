package com.db.dbworld.app.appupdate.controller;

import com.db.dbworld.api.response.ApiResponse;
import com.db.dbworld.app.appupdate.model.AppDeviceCheckIn;
import com.db.dbworld.app.appupdate.service.AppDeviceService;
import com.db.dbworld.app.appupdate.service.LiveRolloutService;
import com.db.dbworld.app.appupdate.service.LiveRolloutService.Rollout;
import com.db.dbworld.core.context.UserContext;
import jakarta.validation.Valid;
import lombok.RequiredArgsConstructor;
import org.springframework.dao.DataIntegrityViolationException;
import org.springframework.http.CacheControl;
import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.*;

/**
 * Device endpoints the Android app calls.
 *   POST /api/app/devices/check-in  signed in: report the installed version, bundle and device
 *   GET  /api/app/live-rollout      public: whether this install may download a new live bundle
 */
@RestController
@RequestMapping("/api/app")
@RequiredArgsConstructor
public class AppDeviceController {

    private final AppDeviceService deviceService;
    private final LiveRolloutService liveRollout;
    private final UserContext userContext;

    @PostMapping("/devices/check-in")
    public ApiResponse<Void> checkIn(@Valid @RequestBody AppDeviceCheckIn body) {
        try {
            deviceService.checkIn(userContext.userId(), body);
        } catch (DataIntegrityViolationException concurrentFirstCheckIn) {
            // Two check-ins from a fresh install can race to insert the row; by now the other one
            // has committed it, so a second attempt updates that row instead.
            deviceService.checkIn(userContext.userId(), body);
        }
        return ApiResponse.success("Checked in");
    }

    @GetMapping("/live-rollout")
    public ResponseEntity<ApiResponse<Rollout>> liveRollout() {
        return ResponseEntity.ok()
                .cacheControl(CacheControl.noStore())
                .body(ApiResponse.success(liveRollout.current()));
    }
}
