/**
 * Deterministic 0..99 bucket for staged live-update rollout. Hashing the install id together with
 * the bundle id keeps a device in the same bucket while the admin raises the percentage, but
 * reshuffles devices for every new bundle so the same phones are not always first.
 */
export async function rolloutBucket(installId, bundleId) {
  const data = new TextEncoder().encode(`${installId}:${bundleId}`);
  const digest = new DataView(await crypto.subtle.digest('SHA-256', data));
  return digest.getUint32(0) % 100;
}

/** True when this device may take the bundle under the current rollout setting. */
export async function isInRollout(rollout, installId, bundleId) {
  if (!rollout || rollout.paused) return false;
  const percent = Number(rollout.percent);
  if (!Number.isFinite(percent) || percent <= 0) return false;
  if (percent >= 100) return true;
  if (!installId) return false;
  return (await rolloutBucket(installId, bundleId)) < percent;
}
