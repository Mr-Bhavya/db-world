import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it, vi } from 'vitest';
import { ThemeTokensProvider } from '@shared/theme/ThemeContext';
import tenBit from '@assets/images/media-badges/10-bit.svg';
import hevc from '@assets/images/media-badges/hevc.svg';
import atmos from '@assets/images/media-badges/dolby-atmos.svg';
import dolbyDigital from '@assets/images/media-badges/dolby-digital.svg';
import imax from '@assets/images/media-badges/imax.svg';
import imaxEnhanced from '@assets/images/media-badges/imax-enhanced.svg';
import ds4k from '@assets/images/media-badges/ds4k.svg';
import fhd from '@assets/images/media-badges/fhd.svg';
import dolbyDigitalPlus from '@assets/images/media-badges/dolby-digital-plus.svg';
import h264 from '@assets/images/media-badges/h264.svg';
import dci2k from '@assets/images/media-badges/2k.svg';
import eightK from '@assets/images/media-badges/8k.svg';
import uhd from '@assets/images/media-badges/4k.svg';
import hdr10Plus from '@assets/images/media-badges/hdr10-plus.svg';
import sdr from '@assets/images/media-badges/sdr.svg';
import MediaFormatBadge from '../../../media/MediaFormatBadge';
import TechBadgeRow from './TechBadgeRow';

const render = files => renderToStaticMarkup(
  <ThemeTokensProvider><TechBadgeRow files={files} /></ThemeTokensProvider>,
);
const imageSource = asset => renderToStaticMarkup(<img src={asset} alt="" />).match(/src="[^"]*"/)[0];

describe('TechBadgeRow', () => {
  it('shows presentation, bit depth and audio tags from the best file', () => {
    const markup = render([
      { general: { fileName: 'Film.720p.mkv' }, video: { resolution: '1280x720', bitDepth: 8 } },
      {
        general: { fileName: 'Film.1080p.DS4K.IMAX.mkv' },
        video: { resolution: '1920x1080', bitDepth: 10, format: 'HEVC' },
        audio: [{ format: 'Dolby Digital Plus with Dolby Atmos' }],
      },
    ]);
    for (const label of ['10-bit', 'DS4K', 'IMAX', 'ATMOS', 'HEVC']) {
      expect(markup).toContain(`alt="${label}"`);
      expect(markup).not.toContain(`>${label}<`);
    }
    expect(markup).toContain(imageSource(dolbyDigitalPlus));
    expect(markup).not.toContain('>Dolby Digital Plus<');
    for (const asset of [tenBit, ds4k, hevc, atmos, imax]) {
      expect(markup).toContain(imageSource(asset));
    }
    expect(markup).not.toContain('>8-bit<');
    expect(markup).not.toContain(imageSource(imaxEnhanced));
    expect(markup).not.toContain(imageSource(dolbyDigital));
  });

  it('keeps QHD and unknown formats readable without claiming another logo', () => {
    const markup = render([{
      video: { resolution: '2560x1440', format: 'AV1' },
      technicalInfo: { presentationTags: ['IMAX Enhanced'] },
    }]);
    expect(markup).toContain('>1440p<');
    expect(markup).toContain('alt="AV1"');
    expect(markup).not.toContain('>AV1<');
    expect(markup).toContain(imageSource(imaxEnhanced));
    expect(markup).not.toContain(imageSource(dci2k));
    expect(markup).not.toContain(imageSource(uhd));
    expect(markup).not.toContain(imageSource(imax));
  });

  it.each([
    ['1920x1080', fhd, '1080p'],
    ['2048x858', dci2k, '2K'],
    ['7680x4320', eightK, '8K'],
  ])('uses accurate downloaded resolution artwork for %s', (resolution, asset, label) => {
    const markup = render([{ video: { resolution, bitDepth: 8 } }]);
    expect(markup).toContain(imageSource(asset));
    expect(markup).toContain(`alt="${label}"`);
    expect(markup).not.toContain('8-bit');
    expect(markup).not.toContain(imageSource(sdr));
  });

  it('shows downloaded HDR10+ artwork and exact text for unsupported codecs and depths', () => {
    const markup = render([{
      video: { hdrDetails: 'HDR10+', bitDepth: 12, format: 'AVC' },
      audio: [{ format: 'TrueHD with Dolby Atmos' }, { format: 'DTS-HD MA' }],
    }]);
    expect(markup).toContain(imageSource(hdr10Plus));
    expect(markup).toContain(imageSource(atmos));
    expect(markup).toContain('alt="HDR10+"');
    expect(markup).toContain(imageSource(h264));
    expect(markup).not.toContain('>H.264<');
    for (const label of ['12-bit', 'TrueHD', 'DTS-HD']) {
      expect(markup).toContain(`>${label}<`);
    }
    expect(markup).not.toContain('>HDR10<');
    expect(markup).not.toContain(imageSource(dolbyDigital));
  });

  it('recognizes explicit HLG and SDR without assuming either from missing data', () => {
    expect(render([{ video: { transferCharacteristics: 'ARIB STD-B67' } }])).toContain('>HLG<');
    expect(render([{ video: { hdrDetails: 'SDR' } }])).toContain(imageSource(sdr));
    const unknown = render([{ video: { bitDepth: 8 } }]);
    expect(unknown).not.toContain('>HLG<');
    expect(unknown).not.toContain('>SDR<');
  });

  it('uses only artwork when available and only text when no exact artwork exists', () => {
    const renderBadge = label => renderToStaticMarkup(
      <ThemeTokensProvider><MediaFormatBadge label={label} /></ThemeTokensProvider>,
    );
    const logo = renderBadge('HEVC');
    expect(logo).toContain('alt="HEVC"');
    expect(logo).toContain('title="HEVC"');
    expect(logo).not.toContain('>HEVC<');
    const fallback = renderBadge('HDR10');
    expect(fallback).toContain('>HDR10<');
    expect(fallback).not.toContain('<img');
  });

  it('keeps artwork separate from readable fallback formats in Download rows', () => {
    const markup = renderToStaticMarkup(
      <ThemeTokensProvider><TechBadgeRow layout="download" files={[{
        video: { resolution: '1920x1080', format: 'HEVC', hdrDetails: 'HDR10+' },
        audio: [{ format: 'E-AC-3' }],
      }]} /></ThemeTokensProvider>,
    );
    expect(markup).toContain('alt="1080p"');
    expect(markup).toContain('alt="HEVC"');
    expect(markup).toContain(imageSource(dolbyDigitalPlus));
    expect(markup).not.toContain('Other formats:');
    expect(markup).not.toContain('>HEVC<');
    expect(markup).not.toContain('background-color:#141414');
  });

  it('uses dark lettering on light surfaces while preserving downloaded gradients', () => {
    vi.stubGlobal('window', {});
    vi.stubGlobal('localStorage', { getItem: () => 'light' });
    try {
      const markup = renderToStaticMarkup(
        <ThemeTokensProvider><MediaFormatBadge label="ATMOS" plain /></ThemeTokensProvider>,
      );
      const source = markup.match(/src="([^"]+)"/)[1];
      const svg = decodeURIComponent(source.slice(source.indexOf(',') + 1));
      expect(svg).toContain(':root{color:#000000;');
      expect(svg).toContain('url(#gold-badge12)');
      expect(svg).toContain('--gold-1:#fbeec4');
      expect(markup).not.toContain('background-color:#141414');
      expect(markup).toContain('alt="ATMOS"');
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it('renders dark-theme artwork without backing plates and preserves the original FHD ink', () => {
    const renderBadge = label => renderToStaticMarkup(
      <ThemeTokensProvider><MediaFormatBadge label={label} plain /></ThemeTokensProvider>,
    );
    const mono = renderBadge('IMAX');
    expect(mono).toContain('filter:brightness(0) invert(1)');
    expect(mono).not.toContain('background-color:#ffffff');
    const markup = renderBadge('FHD');
    expect(markup).toContain(imageSource(fhd));
    expect(markup).toContain('height:40px');
    expect(markup).not.toContain('background-color:#ffffff');
  });

  it('hides 8-bit in hero and download tags while preserving higher bit depths', () => {
    for (const layout of ['hero', 'download']) {
      const markup = renderToStaticMarkup(<ThemeTokensProvider><TechBadgeRow layout={layout}
        files={[{ video: { resolution: '1920x1080', format: 'AVC', bitDepth: 8 } }]} /></ThemeTokensProvider>);
      expect(markup).not.toContain('8-bit');
      expect(markup).toContain('alt="H.264"');
      expect(markup).toContain('border:none');
    }
    expect(render([{ video: { bitDepth: 10 } }])).toContain('alt="10-bit"');
  });

  it('themes only AV1 lettering on a dark hero even when the app theme is light', () => {
    vi.stubGlobal('window', {});
    vi.stubGlobal('localStorage', { getItem: () => 'light' });
    try {
      const markup = renderToStaticMarkup(<ThemeTokensProvider><TechBadgeRow layout="hero"
        files={[{ video: { format: 'AV1' }, audio: [{ format: 'E-AC-3' }] }]} /></ThemeTokensProvider>);
      const source = markup.match(/src="([^"]+)" alt="AV1"/)[1];
      const svg = decodeURIComponent(source.slice(source.indexOf(',') + 1));
      expect(svg).toContain('<svg fill="#ffffff" ');
      for (const color of ['#fbac30', '#12b17d', '#bb255c']) expect(svg).toContain(color);
      expect(markup).toContain('filter:brightness(0) invert(1)');
    } finally {
      vi.unstubAllGlobals();
    }
  });
});
