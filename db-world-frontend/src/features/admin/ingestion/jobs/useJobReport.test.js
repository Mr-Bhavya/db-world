import { describe, expect, it, vi } from 'vitest';
import { getJobReport } from '../services/ingestionApi';
import { useJobReport } from './useJobReport';

vi.mock('@tanstack/react-query', () => ({ useQuery: (options) => options }));
vi.mock('../services/ingestionApi', () => ({ getJobReport: vi.fn() }));

describe('useJobReport', () => {
  it('accepts raw and wrapped HTML reports', async () => {
    const query = useJobReport('job-123', true);
    getJobReport.mockResolvedValueOnce('<p>raw</p>').mockResolvedValueOnce({ data: '<p>wrapped</p>' });

    await expect(query.queryFn()).resolves.toBe('<p>raw</p>');
    await expect(query.queryFn()).resolves.toBe('<p>wrapped</p>');
    expect(getJobReport).toHaveBeenCalledWith('job-123');
  });

  it('rejects invalid reports and disables fetching without an open job', async () => {
    getJobReport.mockResolvedValueOnce({ data: null });
    await expect(useJobReport('job-123', true).queryFn()).rejects.toThrow('Invalid job report response');
    expect(useJobReport(null, true).enabled).toBe(false);
    expect(useJobReport('job-123', false).enabled).toBe(false);
  });
});
