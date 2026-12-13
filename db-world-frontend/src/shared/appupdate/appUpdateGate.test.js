import { describe, it, expect } from 'vitest';
import { adminAudienceDecision, isUpdateRequired, shouldOpenBrowserForUpdateFailure } from './AppUpdateGate';

describe('isUpdateRequired', () => {
  it('requires an update only below a valid compatibility floor', () => {
    expect(isUpdateRequired(10, 11)).toBe(true);
    expect(isUpdateRequired(11, 11)).toBe(false);
    expect(isUpdateRequired(12, 11)).toBe(false);
  });

  describe('shouldOpenBrowserForUpdateFailure', () => {
    it('opens the browser for explicit native start failures', () => {
      expect(shouldOpenBrowserForUpdateFailure({ code: 'DOWNLOAD_START_FAILED' })).toBe(true);
    });

    it('opens the browser when the installed app did not expose a structured error code', () => {
      expect(shouldOpenBrowserForUpdateFailure({
        message: 'Could not start update download: Download storage is unavailable',
      })).toBe(true);
      expect(shouldOpenBrowserForUpdateFailure({
        message: 'The AppUpdate plugin is not implemented on android',
      })).toBe(true);
      expect(shouldOpenBrowserForUpdateFailure({
        message: 'A valid HTTPS URL and version code are required',
      })).toBe(true);
    });

    it('does not hide package-verification failures behind the browser', () => {
      expect(shouldOpenBrowserForUpdateFailure({ code: 'INVALID_APK' })).toBe(false);
      expect(shouldOpenBrowserForUpdateFailure({ message: 'Network request failed' })).toBe(false);
    });
  });

  it('does not block when either version is missing or invalid', () => {
    expect(isUpdateRequired(0, 11)).toBe(false);
    expect(isUpdateRequired(10, undefined)).toBe(false);
    expect(isUpdateRequired(10, '11')).toBe(false);
  });
});

/**
 * Who sees an admin-audience release, and — the part that actually broke — when the answer is
 * "not yet" rather than "no".
 *
 * Every release up to v3.0.26 shipped `releaseAudience: "all"`, which takes the immediate path and
 * never reaches this logic at all. v3.0.27 and v3.0.28 were published admin-only, and the update
 * prompt stopped appearing — including for the admin who published them.
 */
describe('adminAudienceDecision', () => {
  it('shows the update to an admin', () => {
    expect(adminAudienceDecision({ loading: false, isAuthenticated: true, role: 'ADMIN' }))
      .toBe('show');
  });

  it('shows the update to an owner', () => {
    expect(adminAudienceDecision({ loading: false, isAuthenticated: true, role: 'OWNER' }))
      .toBe('show');
  });

  it('accepts a ROLE_ prefix and odd casing, as the token may carry either', () => {
    expect(adminAudienceDecision({ loading: false, isAuthenticated: true, role: 'ROLE_admin' }))
      .toBe('show');
    expect(adminAudienceDecision({ loading: false, isAuthenticated: true, role: '  Owner ' }))
      .toBe('show');
  });

  it('discards it for a signed-in non-admin — that is a real answer', () => {
    expect(adminAudienceDecision({ loading: false, isAuthenticated: true, role: 'USER' }))
      .toBe('discard');
  });

  it('waits while the initial verify is still running', () => {
    expect(adminAudienceDecision({ loading: true, isAuthenticated: false, role: null }))
      .toBe('wait');
  });

  it('waits while the app is biometric-locked, even though loading is already false', () => {
    // THE bug. The auth context starts a biometric session at
    // `{ ...INITIAL_AUTH, loading: false, locked: true }`: loading is false while role is still
    // null, because the fingerprint prompt has not been answered yet. Reading that as "resolved,
    // not an admin" discarded the update before the user could possibly have unlocked, and it
    // was never re-evaluated after they did.
    expect(adminAudienceDecision({ loading: false, locked: true, isAuthenticated: false, role: null }))
      .toBe('wait');
  });

  it('shows it once the unlock completes and the role lands', () => {
    expect(adminAudienceDecision({ loading: false, locked: false, isAuthenticated: true, role: 'OWNER' }))
      .toBe('show');
  });

  it('keeps waiting for an anonymous visitor, who may still sign in', () => {
    // Covers "use password instead" too: the lock is dismissed but nobody is signed in yet, so
    // discarding here would lose the update for the login that is about to happen.
    expect(adminAudienceDecision({ loading: false, locked: false, isAuthenticated: false, role: null }))
      .toBe('wait');
  });

  it('does not throw on a missing or malformed auth snapshot', () => {
    expect(adminAudienceDecision(undefined)).toBe('wait');
    expect(adminAudienceDecision({})).toBe('wait');
    expect(adminAudienceDecision({ loading: false, isAuthenticated: true, role: 42 })).toBe('discard');
  });
});
