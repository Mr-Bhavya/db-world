import { describe, expect, it } from 'vitest';
import { resolveJobDetails } from './jobDetails';

describe('job details', () => {
  it('never treats FFmpeg milliseconds as download bytes', () => {
    const result = resolveJobDetails({
      live: { status: 'SUCCESS', step: 'FFMPEG', progress: { phase: 'processing', downloaded: 3000, total: 3000 } },
      persisted: { downloadedBytes: 1024000, totalBytes: 1024000, fileName: 'movie.mkv' },
    }, { jobId: 'job' });
    expect(result.transfer).toEqual({ downloaded: 1024000, total: 1024000 });
    expect(result.live.fileName).toBe('movie.mkv');
    expect(result.isDownloading).toBe(false);
  });

  it('uses retained transfer metrics and frozen timing after completion', () => {
    const result = resolveJobDetails({
      live: { status: 'SUCCESS', elapsedMs: 5000, pausedMs: 2000, transfer: { downloaded: 4000, total: 4000 } },
      persisted: { startedAt: '2027-01-01T10:00:00Z', completedAt: '2027-01-01T10:00:07Z' },
    });
    expect(result.live.wallTimeMs).toBe(7000);
    expect(result.live.elapsedMs).toBe(5000);
    expect(result.transfer.total).toBe(4000);
    expect(result.terminal).toBe(true);
  });

  it('supports live downloads and legacy history without inventing unavailable values', () => {
    const active = resolveJobDetails({ live: { status: 'DOWNLOADING', progress: { phase: 'downloading', total: 9000 } } });
    expect(active.isDownloading).toBe(true);
    expect(active.transfer.total).toBe(9000);
    const legacy = resolveJobDetails({ persisted: { status: 'FAILED' } }, { jobId: 'old' });
    expect(legacy.transfer.total).toBeUndefined();
    expect(legacy.live.elapsedMs).toBeUndefined();
    expect(legacy.live.jobId).toBe('old');
  });
});
