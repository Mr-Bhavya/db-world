import { describe, expect, it } from 'vitest';
import { createAppHistory, parentRoute } from './backNavigation';

const entry = (key, pathname) => ({ key, pathname });
describe('Android internal Back history', () => {
  it('does not trust cold deep-link browser history, and falls back to parent or home', () => {
    const history = createAppHistory(entry('external-history-key', '/db-weather'));
    expect(history.back()).toBe(false);
    expect(parentRoute('/db-weather')).toBe('/');
    expect(parentRoute('/downloads/123')).toBe('/downloads');
  });
  it('preserves fast consecutive Back presses without dropping either event', () => {
    const history = createAppHistory(entry('a', '/'));
    history.observe(entry('b', '/downloads'), 'PUSH');
    history.observe(entry('c', '/downloads/123'), 'PUSH');
    expect(history.back()).toBe(true);
    expect(history.current.pathname).toBe('/downloads');
    expect(history.back()).toBe(true);
    expect(history.current.pathname).toBe('/');
    expect(history.back()).toBe(false);
  });
  it('handles replace and truncates forward history on a new navigation', () => {
    const history = createAppHistory(entry('a', '/'));
    history.observe(entry('b', '/first'), 'PUSH');
    history.observe(entry('c', '/updated'), 'REPLACE');
    expect(history.back()).toBe(true);
    history.observe(entry('d', '/new'), 'PUSH');
    expect(history.back()).toBe(true);
    expect(history.current.pathname).toBe('/');
  });
});
