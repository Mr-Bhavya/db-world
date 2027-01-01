import { beforeEach, describe, expect, it, vi } from 'vitest';
import axios from '@shared/components/ui/utils/AxiosInstants';
import { getJobDetails, getJobHistory } from './ingestionApi';

vi.mock('@shared/components/ui/utils/AxiosInstants', () => ({ default: { get: vi.fn() } }));

describe('job inspection API', () => {
  beforeEach(() => vi.clearAllMocks());

  it('unwraps persisted job details and paged history for their consumers', async () => {
    const details = { persisted: { jobId: 'job', totalBytes: 4000 } };
    const history = { content: [{ jobId: 'job' }], totalElements: 1 };
    axios.get.mockResolvedValueOnce({ data: { success: true, data: details } })
      .mockResolvedValueOnce({ data: { success: true, data: history } });
    expect(await getJobDetails('job')).toEqual(details);
    expect(await getJobHistory()).toEqual(history);
  });

  it('surfaces unsuccessful envelopes instead of displaying empty successful views', async () => {
    axios.get.mockResolvedValue({ data: { success: false, message: 'Job not found' } });
    await expect(getJobDetails('missing')).rejects.toThrow('Job not found');
    await expect(getJobHistory()).rejects.toThrow('Job not found');
  });
});
