import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { MemoryRouter } from 'react-router-dom';
import { describe, expect, it } from 'vitest';
import { ThemeTokensProvider } from '@shared/theme/ThemeContext';
import OverviewSection from './OverviewSection';

describe('AI take', () => {
  it('starts compact, renders emphasis, and keeps missing considerations honest', () => {
    const record = {
      type: 'MOVIE', tmdb: {},
      editorialSource: 'AI', editorialNote: 'A **visual** film.\n\nA second paragraph.',
      aiBestFor: 'Fans of action.',
    };
    const markup = renderToStaticMarkup(
      React.createElement(MemoryRouter, null,
        React.createElement(ThemeTokensProvider, null, React.createElement(OverviewSection, { record }))),
    );
    expect(markup).toContain('aria-expanded="false"');
    expect(markup).toContain('<strong>visual</strong>');
    expect(markup).not.toContain('A second paragraph.');
    expect(markup).not.toContain('No important limitation was identified');
  });
});
