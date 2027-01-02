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
      expect(markup).toContain('>No</dd>');
      expect(markup).not.toContain('>Forced</dt>');
    });

    it('preserves complete matched metadata when runtime audio ordering differs', () => {
      const info = {
        video: { resolution: '3840x2160', colourPrimaries: 'BT.2020', maxCLL: 1000 },
        audio: [
          { language: 'Hindi', format: 'AAC', bitDepth: 24 },
          { language: 'English', format: 'AAC', bitDepth: 16 },
        ],
        technicalInfo: { audioSources: [{ track: 1, platforms: ['JHS'] }, { track: 2, platforms: ['AMAZON'] }] },
      };
      const markup = renderToStaticMarkup(React.createElement(MediaInfoContent, {
        variants: [], info,
        audioTracks: [{ id: 9, language: 'English', format: 'AAC' }],
        textTracks: [], curAudio: 9, curText: -1,
      }));
      const first = markup.match(/<section\b[^>]*>[\s\S]*?<\/section>/g)
        .find(section => section.includes('Audio 1 (PLAYING)'));
      expect(first).toContain('AMAZON');
      expect(first).toContain('16 bits');
      expect(first).not.toContain('JHS');
      expect(markup).toContain('24 bits');
      expect(markup).toContain('Color and HDR');
      expect(markup).toContain('1000 cd/m2');
    });

    it('does not infer SDR from a variant with no dynamic-range metadata', () => {
      const markup = renderToStaticMarkup(React.createElement(MediaInfoContent, {
        variants: [{ mediaFileId: 'file', resolution: '1920x1080', codec: 'HEVC' }],
        curQualityId: 'file', audioTracks: [], textTracks: [],
      }));
      expect(markup).toContain('Full HD');
      expect(markup).not.toContain('SDR');
    });

    it('starts with overview navigation and keeps full encoding settings in a collapsed disclosure', () => {
      const settings = 'cabac=1 / ref=2 / deblock=1:-1:-1 / analyse=0x1:0x111';
      const markup = renderToStaticMarkup(React.createElement(MediaInfoContent, {
        info: { general: { format: 'Matroska' }, video: { format: 'AVC', encodingSettings: settings } },
      }));
      expect(markup).toContain('aria-label="Media info sections"');
      expect(markup).toMatch(/role="tab" aria-selected="true"[^>]*>Overview/);
      expect(markup).toContain('role="tabpanel" hidden=""');
      expect(markup).toContain('<details');
      expect(markup).not.toMatch(/<details[^>]*\bopen(?:=|\s|>)/);
      expect(markup).toContain('aria-label="Full encoding settings"');
      expect(markup).toMatch(/<details\b[^>]*>[\s\S]*?<pre\b[^>]*aria-label="Full encoding settings"[\s\S]*?<\/pre><\/details>/);
      for (const setting of settings.split(' / ')) expect(markup).toContain(setting);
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
