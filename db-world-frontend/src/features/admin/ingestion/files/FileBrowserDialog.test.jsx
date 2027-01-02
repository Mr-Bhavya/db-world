import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import FileBrowserDialog from './FileBrowserDialog';
import { useFileBrowser } from '../hooks/useFileBrowser';

vi.mock('@shared/theme', () => ({
  useT: () => ({
    main: '#fff', text: '#111', textMuted: '#555', border: '#ccc', borderHover: '#aaa',
    teal: '#077', tealBg: '#def', actionPrimary: '#077', actionPrimaryHover: '#055',
    actionOnPrimary: '#fff', hoverBg: '#eee', inputBg: '#fff',
  }),
}));
vi.mock('@shared/components/SheetDialog', () => ({
  default: ({ children }) => <div>{children}</div>,
}));
vi.mock('../hooks/useFileBrowser', () => ({ useFileBrowser: vi.fn() }));

beforeEach(() => {
  vi.mocked(useFileBrowser).mockReturnValue({
    data: [
      { name: 'Movies', path: '/temp/Movies', directory: true },
      { name: 'Clip.mkv', path: '/temp/Clip.mkv', directory: false, size: 1024, extension: 'mkv' },
    ],
    isLoading: false,
    error: null,
    refetch: vi.fn(),
  });
});

describe('FileBrowserDialog', () => {
  it('renders concise folder navigation and multi-file actions', () => {
    const markup = renderToStaticMarkup(
      <FileBrowserDialog open folderMode allowMultiple onClose={vi.fn()} onSelect={vi.fn()} />,
    );
    expect(markup).toContain('Search this folder');
    expect(markup).toContain('Open folder Movies');
    expect(markup).toContain('aria-label="Clip.mkv"');
    expect(markup).toContain('Select visible files');
    expect(markup).toContain('Use folder');
    expect(markup).not.toContain('Selection summary');
    expect(markup).not.toContain('How selection works');
  });

  it('keeps the single-file picker free of multi-select and folder actions', () => {
    const markup = renderToStaticMarkup(
      <FileBrowserDialog open onClose={vi.fn()} onSelect={vi.fn()} />,
    );
    expect(markup).toContain('Use file');
    expect(markup).not.toContain('Use folder');
    expect(markup).not.toContain('Select visible files');
  });

  it('shows an explicit retry when browsing fails', () => {
    vi.mocked(useFileBrowser).mockReturnValue({
      data: [], isLoading: false, error: new Error('Storage unavailable'), refetch: vi.fn(),
    });
    const markup = renderToStaticMarkup(
      <FileBrowserDialog open onClose={vi.fn()} onSelect={vi.fn()} />,
    );
    expect(markup).toContain('Storage unavailable');
    expect(markup).toContain('Retry');
  });
});
