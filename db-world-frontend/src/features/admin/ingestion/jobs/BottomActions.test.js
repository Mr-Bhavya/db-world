import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it, vi } from 'vitest';
import { BottomActions } from './BottomActions';

vi.mock('./JobActions', () => ({ default: () => null }));

describe('job card actions', () => {
  it.each([false, true])('shows details without a duplicate copy action (compact: %s)', compact => {
    const markup = renderToStaticMarkup(React.createElement(BottomActions, {
      job: { jobId: 'job' }, compact, onOpenInfo: () => {},
    }));

    expect(markup).toContain('Open job details and logs');
    expect(markup).toContain(compact ? 'MuiIconButton-colorPrimary' : 'MuiButton-colorPrimary');
    expect(markup).not.toContain('Copy URL');
    expect(markup).not.toContain('Copy source URL');
  });
});
