import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { afterEach, describe, expect, it, vi } from 'vitest';
import LogViewerDrawer from './LogViewerDrawer';
import { downloadJobReport } from './useJobReport';
import { injectLogTheme } from '../utils/logTheme';

vi.mock('@shared/theme', () => ({
  useT: () => ({ border: '#ccc', info: '#123', error: '#a00', success: '#070', warning: '#850', teal: '#077' }),
}));
vi.mock('@shared/components/SheetDialog', () => ({
  default: ({ children }) => <div>{children}</div>,
}));
vi.mock('./useJobReport', async (importOriginal) => {
  const actual = await importOriginal();
  return {
    ...actual,
    useJobReport: () => ({
      data: '<html><head></head><body><p>First event</p><p>Second event</p></body></html>',
      isLoading: false,
      isFetching: false,
      error: null,
      refetch: vi.fn(),
    }),
  };
});

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe('job report', () => {
  it('hides the secondary toolbar when embedded but retains standalone controls', () => {
    const embedded = renderToStaticMarkup(<LogViewerDrawer jobId="job" open embedded />);
    const standalone = renderToStaticMarkup(<LogViewerDrawer jobId="job" open />);

    expect(embedded).not.toContain('Refresh job logs');
    expect(embedded).not.toContain('Download HTML report');
    expect(embedded).toContain('title="Job Report"');
    expect(standalone).toContain('Refresh job logs');
    expect(standalone).toContain('Download HTML report');
  });

  it('downloads the styled report with all events and releases the temporary URL', async () => {
    const link = { click: vi.fn(), remove: vi.fn() };
    const createObjectURL = vi.fn(() => 'blob:report');
    const revokeObjectURL = vi.fn();
    const appendChild = vi.fn();
    vi.stubGlobal('URL', { createObjectURL, revokeObjectURL });
    vi.stubGlobal('document', { createElement: vi.fn(() => link), body: { appendChild } });
    const original = '<html><head></head><body><p>First event</p><p>Second event</p></body></html>';
    const styled = injectLogTheme(original, {
      isDark: false,
      T: { info: '#123', error: '#a00', success: '#070', warning: '#850', teal: '#077' },
    });

    downloadJobReport(styled, 'job-123');

    const blob = createObjectURL.mock.calls[0][0];
    expect(blob.type).toBe('text/html;charset=utf-8');
    expect(await blob.text()).toContain('<style>');
    expect(await blob.text()).toContain('<p>First event</p><p>Second event</p>');
    expect(link.download).toBe('job-job-123.html');
    expect(appendChild).toHaveBeenCalledWith(link);
    expect(link.click).toHaveBeenCalledOnce();
    expect(link.remove).toHaveBeenCalledOnce();
    expect(revokeObjectURL).toHaveBeenCalledWith('blob:report');
  });
});
