import { describe, expect, it } from 'vitest';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';

import { MediaInfoContent, webAudioTracks, webTextTracks } from './DbWorldVideoPlayer';

describe('web player track metadata fallback', () => {
  it('keeps backend audio metadata when browser audioTracks is unavailable', () => {
    expect(webAudioTracks([
      { language: 'Hindi', format: 'E-AC-3', channels: 6, bitRate: 640000 },
    ])).toEqual([
      expect.objectContaining({
        language: 'Hindi',
        channels: 6,
        unavailableOnWeb: true,
      }),
    ]);
  });

  describe('media information', () => {
    it('shows the source of the playing audio track along with its playing status', () => {
      const info = {
        general: {},
        audio: [{ language: 'Hindi', format: 'AAC' }],
        technicalInfo: { audioSources: [{ track: 1, platforms: ['JHS'] }] },
      };
      const markup = renderToStaticMarkup(React.createElement(MediaInfoContent, {
        variants: [], curQualityId: null, info,
        audioTracks: webAudioTracks(info.audio), textTracks: [], curAudio: 0, curText: -1,
      }));
      expect(markup).toContain('PLAYING');
      expect(markup).toContain('JHS');
      expect(markup).toContain('Source');
      expect(markup).not.toContain('Currently off');
    });

    it('does not present a string No subtitle flag as Yes', () => {
      const markup = renderToStaticMarkup(React.createElement(MediaInfoContent, {
        variants: [], curQualityId: null, info: null, audioTracks: [],
        textTracks: [{ id: 0, language: 'English', defaultFlag: 'No' }], curAudio: -1, curText: -1,
      }));
      expect(markup).toContain('Default');
      expect(markup).toContain('>No</span>');
      expect(markup).not.toContain('>Forced</span>');
    });
  });

  it('keeps embedded subtitle metadata visible but read-only', () => {
    expect(webTextTracks([
      { language: 'English', format: 'S_TEXT/UTF8', forced: 'No' },
    ])).toEqual([
      expect.objectContaining({
        language: 'English',
        unavailableOnWeb: true,
      }),
    ]);
  });
});
