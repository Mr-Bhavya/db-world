import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import axios from 'axios';
import { refreshAccessToken } from './AxiosInstants';
import { clearSession, setAccessToken, setRefreshToken } from '@shared/auth/tokenStore';

vi.mock('axios', () => ({
  default: {
    post: vi.fn(),
    create: () => ({ interceptors: { request: { use: vi.fn() }, response: { use: vi.fn() } } }),
  },
}));
vi.mock('@capacitor/core', () => ({ Capacitor: { isNativePlatform: () => false } }));
vi.mock('@shared/config/apiBaseUrl', () => ({ getApiBaseUrl: () => 'https://api.example.test' }));
vi.mock('@shared/auth/tokenStore', () => ({
  clientPlatform: () => 'ANDROID',
  clearSession: vi.fn(),
  getAccessToken: vi.fn(),
  getRefreshToken: () => 'old-refresh',
  hasStoredSession: () => true,
  isNativeClient: () => true,
  setAccessToken: vi.fn(),
  setRefreshToken: vi.fn(),
}));

beforeEach(() => {
  vi.resetAllMocks();
  vi.stubGlobal('window', { dispatchEvent: vi.fn() });
  vi.stubGlobal('CustomEvent', class {
    constructor(type) { this.type = type; }
  });
});
afterEach(() => vi.unstubAllGlobals());

const response = { data: { data: { accessToken: 'new-access', refreshToken: 'successor' } } };

describe('refresh request reliability', () => {
  it('retries a lost response with the same refresh credential and persists the successor', async () => {
    axios.post.mockRejectedValueOnce(new Error('response lost')).mockResolvedValueOnce(response);
    expect(await refreshAccessToken()).toBe('new-access');
    expect(axios.post).toHaveBeenCalledTimes(2);
    expect(axios.post.mock.calls[0]).toEqual(axios.post.mock.calls[1]);
    expect(axios.post.mock.calls[0][2]).toMatchObject({
      timeout: 15_000, headers: { 'X-Refresh-Token': 'old-refresh' },
    });
    expect(setRefreshToken).toHaveBeenCalledWith('successor');
  });

  it('coalesces concurrent callers even while the first request is being retried', async () => {
    let complete;
    axios.post.mockRejectedValueOnce({ response: { status: 503 } })
      .mockImplementationOnce(() => new Promise(resolve => { complete = resolve; }));
    const first = refreshAccessToken();
    const second = refreshAccessToken();
    await vi.waitFor(() => expect(complete).toBeTypeOf('function'));
    complete(response);
    expect(await Promise.all([first, second])).toEqual(['new-access', 'new-access']);
    expect(axios.post).toHaveBeenCalledTimes(2);
  });

  it('never retries rejected credentials', async () => {
    const error = { response: { status: 401 } };
    axios.post.mockRejectedValue(error);
    await expect(refreshAccessToken()).rejects.toBe(error);
    expect(axios.post).toHaveBeenCalledTimes(1);
    expect(setAccessToken).not.toHaveBeenCalled();
  });

  it('bounds transient retries without discarding the stored session', async () => {
    const error = new Error('offline');
    axios.post.mockRejectedValue(error);
    await expect(refreshAccessToken()).rejects.toBe(error);
    expect(axios.post).toHaveBeenCalledTimes(2);
    expect(clearSession).not.toHaveBeenCalled();
  });
});
