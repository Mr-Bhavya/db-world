import { describe, expect, it } from 'vitest';

import { formatBytes, lagText, relativeTime, unavailableMessage } from './appDeviceFormat';

describe('app device formatting', () => {
  it('formats update lag without inventing missing data', () => {
    expect(lagText({ status: 'LATEST' })).toBe('Current');
    expect(lagText({ status: 'UNKNOWN' })).toBe('Not reported');
    expect(lagText({ status: 'BEHIND', releasesBehind: 2, daysBehind: 5 })).toBe('2 releases behind, 5 days');
  });

  it('labels missing and recent activity safely', () => {
    const now = Date.parse('2026-01-10T12:00:00.000Z');
    expect(relativeTime(null, now)).toBe('Never');
    expect(relativeTime('2026-01-10T11:58:00.000Z', now)).toBe('2 min ago');
  });

  it('formats storage without treating null as zero bytes', () => {
    expect(formatBytes(null)).toBe('Not reported');
    expect(formatBytes(1536)).toBe('1.5 KB');
    expect(formatBytes(3 * 1024 ** 3)).toBe('3.0 GB');
  });

  it('distinguishes optional endpoints from other failures', () => {
    expect(unavailableMessage({ response: { status: 404 } }, 'Release history'))
      .toBe('Release history is not available on this server yet.');
    expect(unavailableMessage({ response: { status: 500, data: { message: 'Backend unavailable' } } }, 'Diagnostics'))
      .toBe('Backend unavailable');
  });
});
