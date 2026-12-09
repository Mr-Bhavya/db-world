import { describe, expect, it, vi } from 'vitest';
import { runDownloadBatch } from './downloadActions';

describe('bulk download actions', () => {
  it('continues independent downloads but reports partial failure rather than claiming success', async () => {
    const action = vi.fn(async id => {
      if (id === 'second') throw new Error('Android could not restart the transfer');
    });
    await expect(runDownloadBatch(['first', 'second', 'third'], action))
      .rejects.toThrow('1 download action(s) could not be completed');
    expect(action.mock.calls.map(([id]) => id)).toEqual(['first', 'second', 'third']);
  });

  it('preserves the underlying native errors for diagnosis', async () => {
    const nativeError = new Error('Not enough storage');
    let failure;
    try {
      await runDownloadBatch(['a'], () => Promise.reject(nativeError));
    } catch (error) { failure = error; }
    expect(failure.errors).toEqual([nativeError]);
    expect(failure.message).toContain('Not enough storage');
  });
});
