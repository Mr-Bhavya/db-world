import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it, vi } from 'vitest';
import RecordCard from './RecordCard';

vi.mock('./parts/useCardInteraction', () => ({
  default: () => ({
    isMobile: false, tier: 'desktop', isTv: false, hovered: true,
    anchorRect: { left: 0, top: 0, width: 200, height: 300 },
    cardRef: { current: null }, imgError: false, imgLoaded: true,
    setImgError: vi.fn(), setImgLoaded: vi.fn(),
    onMouseEnter: vi.fn(), onMouseLeave: vi.fn(), closeNow: vi.fn(),
    goDetail: vi.fn(), goPlay: vi.fn(),
  }),
}));

vi.mock('./parts/HoverPopup', async () => {
  const { createElement } = await import('react');
  return { default: ({ stillSrc, stillPortrait }) => createElement('span', {
    'data-popup-src': stillSrc, 'data-popup-portrait': String(stillPortrait),
  }) };
});

const record = {
  id: 1, title: 'Example title', type: 'MOVIE', voteAverage: 7.6,
  posterPath: '/poster.jpg', posterPathClean: '/clean-poster.jpg',
  backdropPath: '/backdrop.jpg', backdropPathText: '/text-backdrop.jpg',
};

describe('record hover preview', () => {
  it('keeps the selected poster and does not flash a separate rating overlay', () => {
    const markup = renderToStaticMarkup(React.createElement(RecordCard, {
      record, type: 'poster', imageVariant: 'WITHOUT_TEXT',
    }));
    expect(markup).toContain('data-popup-src="https://image.tmdb.org/t/p/w780/clean-poster.jpg"');
    expect(markup).toContain('data-popup-portrait="true"');
    expect(markup).not.toContain('>7.6<');
    expect(markup).toContain('>Example title<');
  });

  it('retains the landscape title and rating while opening the matching artwork', () => {
    const markup = renderToStaticMarkup(React.createElement(RecordCard, {
      record, type: 'standard', imageVariant: 'WITHOUT_TEXT',
    }));
    expect(markup).toContain('data-popup-src="https://image.tmdb.org/t/p/w780/backdrop.jpg"');
    expect(markup).toContain('data-popup-portrait="false"');
    expect(markup).toContain('>Example title<');
    expect(markup.match(/>7\.6</g)).toHaveLength(1);
  });

  it('keeps the prime poster beneath the expanding backdrop', () => {
    const markup = renderToStaticMarkup(React.createElement(RecordCard, { record, type: 'prime' }));
    expect(markup.match(/src="https:\/\/image\.tmdb\.org\/t\/p\/w342\/poster\.jpg"/g)).toHaveLength(2);
    expect(markup).toContain('src="https://image.tmdb.org/t/p/w780/backdrop.jpg"');
  });
});
