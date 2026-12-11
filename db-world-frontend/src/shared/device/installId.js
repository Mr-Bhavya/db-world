const INSTALL_ID_KEY = 'dbworld-install-id';
const VALID = /^[A-Za-z0-9-]{8,64}$/;

function randomId() {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') return crypto.randomUUID();
  const bytes = new Uint8Array(16);
  crypto.getRandomValues(bytes);
  return Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
}

/**
 * A random id for this app installation. It survives logins, logouts and live bundle updates,
 * and is cleared only when the app data is cleared or the app is reinstalled. The backend uses it
 * to replace a rotated push token. Android check-ins additionally report an app-scoped device key
 * so reinstalling can refresh the existing tracker row without reusing push-install identities.
 */
export function getInstallId() {
  try {
    const stored = localStorage.getItem(INSTALL_ID_KEY);
    if (stored && VALID.test(stored)) return stored;
    const fresh = randomId();
    localStorage.setItem(INSTALL_ID_KEY, fresh);
    return fresh;
  } catch {
    return null;
  }
}

/** Stable user key for caches that must reset when a different account signs in. */
export const userKeyOf = (user) => (user ? String(user.userId ?? user.id ?? user.email ?? '') || null : null);
