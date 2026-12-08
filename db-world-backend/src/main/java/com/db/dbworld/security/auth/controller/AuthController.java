package com.db.dbworld.security.auth.controller;

import com.db.dbworld.api.response.ApiResponse;
import com.db.dbworld.payloads.LoginRequest;
import com.db.dbworld.payloads.ResponsePayloads;
import com.db.dbworld.core.user.dto.CreateUserRequest;
import com.db.dbworld.core.user.dto.UserDto;
import com.db.dbworld.security.auth.AuthenticationService;
import com.db.dbworld.security.auth.BiometricDeviceService;
import com.db.dbworld.security.auth.LoginRateLimiter;
import com.db.dbworld.security.dto.AuthToken;
import com.db.dbworld.security.dto.BiometricDeviceDto;
import com.db.dbworld.security.dto.BiometricEnrollRequest;
import com.db.dbworld.security.dto.BiometricExchangeRequest;
import com.db.dbworld.security.dto.ConfirmEmailRequest;
import com.db.dbworld.security.dto.ForgotPasswordRequest;
import com.db.dbworld.security.dto.GoogleLinkRequest;
import com.db.dbworld.security.dto.GoogleSignInRequest;
import com.db.dbworld.security.dto.ResetPasswordRequest;
import com.db.dbworld.security.token.AccountRecoveryService;
import com.db.dbworld.security.dto.SessionContext;
import com.db.dbworld.security.enums.ClientPlatform;
import com.db.dbworld.security.google.GoogleAuthService;
import com.db.dbworld.security.google.GoogleIdTokenVerifier;
import com.db.dbworld.config.JwtProperties;
import com.db.dbworld.core.exception.DbWorldException;
import com.db.dbworld.core.user.service.UserService;
import com.db.dbworld.utils.DbWorldUtils;

import jakarta.servlet.http.HttpServletRequest;
import jakarta.validation.Valid;
import lombok.RequiredArgsConstructor;
import lombok.extern.log4j.Log4j2;

import org.springframework.http.HttpStatus;
import org.springframework.http.ResponseCookie;
import org.springframework.http.ResponseEntity;
import org.springframework.security.core.Authentication;
import org.springframework.web.bind.annotation.*;

import java.util.List;
import java.util.Map;

import static com.db.dbworld.helpers.DbWorldRecords.AuthTokens.REFRESH_TOKEN_COOKIE_NAME;
import static com.db.dbworld.utils.CookieUtil.refreshCookie;
import static com.db.dbworld.utils.CookieUtil.clearRefreshCookie;
import static org.springframework.http.HttpHeaders.SET_COOKIE;

@Log4j2
@RestController
@RequestMapping("/api/auth")
@RequiredArgsConstructor
public class AuthController {

    /**
     * Header native clients use to present the refresh token they hold in secure storage.
     * Web keeps using the httpOnly cookie and never sets this.
     */
    private static final String REFRESH_TOKEN_HEADER = "X-Refresh-Token";

    private final UserService userService;
    private final AuthenticationService authenticationService;
    private final LoginRateLimiter loginRateLimiter;
    private final BiometricDeviceService biometricDeviceService;
    private final GoogleAuthService googleAuthService;
    private final GoogleIdTokenVerifier googleIdTokenVerifier;
    private final AccountRecoveryService accountRecoveryService;
    private final JwtProperties jwtProperties;
    private final DbWorldUtils dbWorldUtils;

    /* ── Register ──────────────────────────────────────────────────── */

    @PostMapping("/register")
    public ApiResponse<UserDto> register(@Valid @RequestBody CreateUserRequest request) {
        log.debug("register called for email={}", request.getEmail());
        UserDto createdUser = userService.createUser(request);
        // Until this is confirmed the address is only a claim, which is why an unverified
        // account will not silently absorb a Google identity (see GoogleAuthService).
        accountRecoveryService.sendVerificationEmail(createdUser.getUserId());
        log.info("New user registered: {}", createdUser.getEmail());
        return ApiResponse.success(
                "Account created. Check your email to confirm your address.", createdUser);
    }

    /* ── Login ─────────────────────────────────────────────────────── */

    @PostMapping("/login")
    public ResponseEntity<ApiResponse<ResponsePayloads.LoginResponse>> login(
            @Valid @RequestBody LoginRequest loginRequest,
            HttpServletRequest request
    ) {
        SessionContext context = sessionContext(request);
        String email = loginRequest.getEmail().toLowerCase();

        // Checked BEFORE authenticate() on purpose: bcrypt at cost 12 is ~250ms of CPU per call,
        // so spending it and then rejecting would leave the flooding problem entirely unsolved.
        loginRateLimiter.checkAllowed(email, context.ipAddress());

        AuthToken tokens;
        try {
            tokens = authenticationService.authenticate(context, email, loginRequest.getPassword());
        } catch (RuntimeException e) {
            // Every rejection counts — bad password, disabled, locked. An attacker learns nothing
            // from the distinction, and treating some failures as free would leave a gap to aim at.
            loginRateLimiter.recordFailure(email, context.ipAddress());
            throw e;
        }
        loginRateLimiter.recordSuccess(email);

        return sessionResponse(tokens, context, "Login successful");
    }

    /* ── Google Sign-In ────────────────────────────────────────────── */

    /**
     * Exchanges a Google ID token for a DB World session.
     *
     * <p>Google only establishes WHO the caller is. Everything downstream — the access token,
     * the rotating refresh token, the session row — is the same machinery a password login
     * uses, so nothing else in the system has to know this sign-in came from Google.
     */
    @PostMapping("/google")
    public ResponseEntity<ApiResponse<ResponsePayloads.LoginResponse>> googleSignIn(
            @Valid @RequestBody GoogleSignInRequest signInRequest,
            HttpServletRequest request
    ) {
        SessionContext context = sessionContext(request);
        AuthToken tokens = googleAuthService.signIn(signInRequest.idToken(), context);
        return sessionResponse(tokens, context, "Signed in with Google");
    }

    /** Lets the client hide the Google button when the server has no client ids configured. */
    @GetMapping("/providers")
    public ApiResponse<Map<String, Object>> providers() {
        return ApiResponse.success(Map.of("google", googleIdTokenVerifier.isEnabled()));
    }

    /* ── Refresh token ─────────────────────────────────────────────── */

    /**
     * Rotates the session: returns a new access token and a new refresh token.
     *
     * <p>Concurrent requests and lost-response retries share a successor within the bounded
     * retry window. Clients still coalesce refreshes to avoid unnecessary requests.
     */
    @PostMapping("/refresh-token")
    public ResponseEntity<?> refreshAccessToken(
            @CookieValue(name = REFRESH_TOKEN_COOKIE_NAME, required = false) String cookieToken,
            HttpServletRequest request
    ) {
        SessionContext context = sessionContext(request);
        String refreshToken = presentedRefreshToken(cookieToken, request);

        if (refreshToken == null) {
            log.warn("Refresh-token request carried neither cookie nor {} header", REFRESH_TOKEN_HEADER);
            return ResponseEntity
                    .status(HttpStatus.UNAUTHORIZED)
                    .body(ApiResponse.error(HttpStatus.UNAUTHORIZED, "No refresh token"));
        }

        if (!isSameOriginXhr(request)) {
            log.warn("Cross-site refresh attempt rejected (platform={}, ip={})",
                    context.platform(), context.ipAddress());
            return ResponseEntity
                    .status(HttpStatus.FORBIDDEN)
                    .body(ApiResponse.error(HttpStatus.FORBIDDEN, "Refresh must be an XHR from an allowed origin"));
        }

        AuthToken tokens = authenticationService.refreshToken(refreshToken, context);

        Map<String, Object> body = context.platform().isNative()
                ? Map.of("accessToken", tokens.accessToken(), "refreshToken", tokens.refreshToken())
                : Map.of("accessToken", tokens.accessToken());

        return ResponseEntity.ok()
                .header(SET_COOKIE, buildRefreshCookie(tokens).toString())
                .body(ApiResponse.success(body));
    }

    /**
     * Connects Google to an existing password account whose email was never verified.
     *
     * <p>Plain sign-in refuses that case on purpose: a matching email proves the caller owns the
     * mailbox, not that they own the local account, and registration never verified the address.
     * Presenting the password supplies the missing half.
     */
    @PostMapping("/google/link")
    public ResponseEntity<ApiResponse<ResponsePayloads.LoginResponse>> googleLink(
            @Valid @RequestBody GoogleLinkRequest linkRequest,
            HttpServletRequest request
    ) {
        SessionContext context = sessionContext(request);
        AuthToken tokens = googleAuthService.linkWithPassword(
                linkRequest.idToken(), linkRequest.password(), context);
        return sessionResponse(tokens, context, "Google connected");
    }

    /* ── Password reset ────────────────────────────────────────────── */

    /**
     * Emails a reset link.
     *
     * <p>Always answers the same way. Reporting whether the address is registered would turn
     * this into an account-enumeration oracle, which matters more than usual on a site holding
     * document wallets — knowing WHO has an account is itself worth something to an attacker.
     */
    @PostMapping("/forgot-password")
    public ApiResponse<Void> forgotPassword(@Valid @RequestBody ForgotPasswordRequest request) {
        accountRecoveryService.requestPasswordReset(request.email());
        return ApiResponse.success(
                "If that email has an account, a reset link is on its way.");
    }

    /** Sets a new password from an emailed link, and signs the account out everywhere. */
    @PostMapping("/reset-password")
    public ApiResponse<Void> resetPassword(@Valid @RequestBody ResetPasswordRequest request) {
        accountRecoveryService.resetPassword(request.token(), request.password());
        return ApiResponse.success("Password updated. Sign in with your new password.");
    }

    /* ── Email verification ────────────────────────────────────────── */

    /** Redeems a verification link. Public: the recipient is not signed in when they click it. */
    @PostMapping("/verify-email/confirm")
    public ApiResponse<Void> confirmEmail(@Valid @RequestBody ConfirmEmailRequest request) {
        accountRecoveryService.confirmEmail(request.token());
        return ApiResponse.success("Email confirmed");
    }

    /**
     * Sends a fresh verification link to the signed-in user.
     *
     * <p>Authenticated rather than taking an address, so it cannot be used to probe which
     * addresses exist or to have this server mail an arbitrary stranger.
     */
    @PostMapping("/verify-email/resend")
    public ApiResponse<Void> resendVerification(Authentication authentication) {
        String email = requireAuth(authentication);
        accountRecoveryService.sendVerificationEmail(
                userService.getUserEntityByEmail(email).getUserId());
        return ApiResponse.success("Verification email sent");
    }

    /* ── Verify ────────────────────────────────────────────────────── */

    @GetMapping("/verify")
    public ApiResponse<Map<String, Object>> verifyToken(Authentication authentication) {

        if (authentication == null || !authentication.isAuthenticated()) {
            log.warn("Verify endpoint hit without authenticated principal");
            throw new DbWorldException(HttpStatus.UNAUTHORIZED, "Invalid authentication");
        }

        var user = userService.getUserEntityByEmail(authentication.getName());
        if (!user.isEnabled() || !user.isAccountNonLocked() || user.isPendingDeletion()) {
            throw new DbWorldException(HttpStatus.UNAUTHORIZED, "Account is unavailable");
        }
        List<String> roles = List.of(user.getRole().getName().name());

        log.debug("verify ok for user [{}], roles={}", authentication.getName(), roles);

        return ApiResponse.success(Map.of(
                "username", authentication.getName(),
                "roles",    roles
        ));
    }

    /* ── Biometric device unlock ───────────────────────────────────── */

    /** Enroll the caller's device — returns a raw device token ONCE, stored on-device behind biometrics. */
    @PostMapping("/biometric/enroll")
    public ApiResponse<Map<String, String>> enrollBiometric(
            Authentication authentication,
            @Valid @RequestBody BiometricEnrollRequest request) {
        String email = requireAuth(authentication);
        String token = biometricDeviceService.enroll(email, request.deviceId(), request.deviceLabel());
        return ApiResponse.success("Biometric device enrolled", Map.of("deviceToken", token));
    }

    /** Public: exchange a device token for a fresh session (same shape as /login). No bearer token. */
    @PostMapping("/biometric/exchange")
    public ResponseEntity<ApiResponse<ResponsePayloads.LoginResponse>> exchangeBiometric(
            @Valid @RequestBody BiometricExchangeRequest exchangeRequest,
            HttpServletRequest request) {
        SessionContext context = sessionContext(request);
        AuthToken tokens = biometricDeviceService.exchange(exchangeRequest.deviceToken(), context);
        return sessionResponse(tokens, context, "Login successful");
    }

    /** List the caller's enrolled devices (device-management UI). */
    @GetMapping("/biometric/devices")
    public ApiResponse<List<BiometricDeviceDto>> listBiometricDevices(Authentication authentication) {
        return ApiResponse.success(biometricDeviceService.list(requireAuth(authentication)));
    }

    /** Revoke one enrolled device for the caller. */
    @DeleteMapping("/biometric/devices/{deviceId}")
    public ApiResponse<Void> revokeBiometricDevice(Authentication authentication, @PathVariable String deviceId) {
        biometricDeviceService.revoke(requireAuth(authentication), deviceId);
        return ApiResponse.success("Biometric device revoked");
    }

    /**
     * These endpoints sit under permitAll /api/auth/** (so /exchange is reachable without a token),
     * so we enforce authentication explicitly for the ones that need it, mirroring /verify.
     */
    private String requireAuth(Authentication authentication) {
        if (authentication == null || !authentication.isAuthenticated()) {
            throw new DbWorldException(HttpStatus.UNAUTHORIZED, "Authentication required");
        }
        return authentication.getName();
    }

    /* ── Logout ────────────────────────────────────────────────────── */

    @PostMapping("/logout")
    public ResponseEntity<ApiResponse<Void>> logout(
            @CookieValue(name = REFRESH_TOKEN_COOKIE_NAME, required = false) String cookieToken,
            HttpServletRequest request
    ) {
        String refreshToken = presentedRefreshToken(cookieToken, request);
        log.debug("logout called (hasRefreshToken={})", refreshToken != null);

        if (refreshToken != null) {
            try {
                authenticationService.revokeRefreshToken(refreshToken);
            } catch (Exception e) {
                log.warn("Logout: refresh token revocation skipped — {}", e.getMessage());
            }
        }
        log.info("User logged out");

        return ResponseEntity.ok()
                .header(SET_COOKIE, clearRefreshCookie(REFRESH_TOKEN_COOKIE_NAME,
                        jwtProperties.cookieSecure(), jwtProperties.cookieSameSite()).toString())
                .body(ApiResponse.success("Logged out successfully"));
    }

    /* ── Internal ──────────────────────────────────────────────────── */

    /** Captures who is asking, so the service layer never touches the servlet request. */
    private SessionContext sessionContext(HttpServletRequest request) {
        return new SessionContext(
                ClientPlatform.from(request.getHeader(ClientPlatform.HEADER)),
                defaultIfBlank(request.getHeader("User-Agent"), "unknown"),
                dbWorldUtils.getClientIpAddress(request));
    }

    /**
     * Reads the refresh token from wherever this client keeps it.
     *
     * <p>Web prefers its httpOnly cookie. Native prefers secure storage so a stale WebView
     * cookie cannot replace the token obtained by its most recent rotation.
     */
    private String presentedRefreshToken(String cookieToken, HttpServletRequest request) {
        String header = request.getHeader(REFRESH_TOKEN_HEADER);
        if (ClientPlatform.from(request.getHeader(ClientPlatform.HEADER)).isNative() && hasText(header)) {
            return header;
        }
        return hasText(cookieToken) ? cookieToken : (hasText(header) ? header : null);
    }

    /**
     * Whether this refresh came from our own client code rather than a cross-site request forged
     * by another website.
     *
     * <p>This is the one endpoint authenticated purely by an ambient credential: the refresh
     * cookie can be configured as {@code SameSite=None} for cross-site deployments, CSRF
     * protection is disabled app-wide, and the handler takes no {@code @RequestBody}. That
     * combination made it reachable by a plain cross-site form POST — a SIMPLE request, so no
     * preflight is sent and CORS never gets a say. The browser attaches the cookie, and the server
     * rotates the token.
     *
     * <p>The attacker cannot read the response, so this stole nothing. What it did was SPEND the
     * victim's refresh token: their browser keeps the old cookie, the server has marked it used,
     * and their next genuine refresh looks exactly like a replay — so {@code handleReuse} revokes
     * the whole family and signs them out. Any site they visited could log them out of DB World at
     * will.
     *
     * <p>The fix is to demand a header no cross-site form can set. Requiring ANY custom header
     * forces the browser to preflight, and the preflight is governed by the CORS allow-list, which
     * a hostile origin fails. Both real clients already send one — the web app sends
     * {@code X-Client-Platform} on every refresh, native additionally sends {@code X-Refresh-Token}
     * — so this rejects the forged request without touching a single legitimate one.
     */
    private static boolean isSameOriginXhr(HttpServletRequest request) {
        return hasText(request.getHeader(ClientPlatform.HEADER))
                || hasText(request.getHeader(REFRESH_TOKEN_HEADER));
    }

    private static boolean hasText(String value) {
        return value != null && !value.isBlank();
    }

    /**
     * Builds the session response.
     *
     * <p>The cookie is always set — it costs nothing and keeps web working — but the token is
     * only echoed in the body for native clients, which have nowhere reliable to keep a
     * cross-site cookie and store it in the Keychain / AndroidKeyStore instead.
     */
    private ResponseEntity<ApiResponse<ResponsePayloads.LoginResponse>> sessionResponse(
            AuthToken tokens, SessionContext context, String message) {

        ResponsePayloads.LoginResponse response = new ResponsePayloads.LoginResponse(
                tokens.accessToken(),
                context.platform().isNative() ? tokens.refreshToken() : null,
                tokens.user());

        return ResponseEntity.ok()
                .header(SET_COOKIE, buildRefreshCookie(tokens).toString())
                .body(ApiResponse.success(message, response));
    }

    private ResponseCookie buildRefreshCookie(AuthToken tokens) {
        return refreshCookie(
                REFRESH_TOKEN_COOKIE_NAME, tokens.refreshToken(), tokens.refreshTokenTtl(),
                jwtProperties.cookieSecure(), jwtProperties.cookieSameSite());
    }

    private static String defaultIfBlank(String value, String fallback) {
        return (value == null || value.isBlank()) ? fallback : value;
    }
}
