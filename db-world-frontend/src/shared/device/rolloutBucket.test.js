import { webcrypto } from 'node:crypto';
import { describe, expect, it } from 'vitest';

import { isInRollout, rolloutBucket } from './rolloutBucket';

if (!globalThis.crypto?.subtle) globalThis.crypto = webcrypto;

describe('rollout bucket', () => {
  it('is stable for an install and bundle, and within 0..99', async () => {
    const first = await rolloutBucket('install-1234', 'a'.repeat(64));
    expect(await rolloutBucket('install-1234', 'a'.repeat(64))).toBe(first);
    expect(first).toBeGreaterThanOrEqual(0);
    expect(first).toBeLessThan(100);
  });

  it('widens the same cohort as the percentage grows', async () => {
    const bundle = 'b'.repeat(64);
    const installs = Array.from({ length: 200 }, (_, i) => `install-${String(i).padStart(4, '0')}`);
    const admitted = async (percent) => {
      const flags = await Promise.all(installs.map((id) => isInRollout({ percent, paused: false }, id, bundle)));
      return installs.filter((_, i) => flags[i]);
    };
    const at25 = await admitted(25);
    const at60 = await admitted(60);
    expect(at25.length).toBeGreaterThan(20);
    expect(at25.length).toBeLessThan(80);
    expect(at25.every((id) => at60.includes(id))).toBe(true);
    expect(await admitted(100)).toHaveLength(200);
  });

  it('admits nobody while paused and no unknown install below 100%', async () => {
    expect(await isInRollout({ percent: 100, paused: true }, 'install-1234', 'c')).toBe(false);
    expect(await isInRollout({ percent: 50, paused: false }, null, 'c')).toBe(false);
  });
});
