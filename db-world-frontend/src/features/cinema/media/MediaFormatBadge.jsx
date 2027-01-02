import React from 'react';
import { Box, Typography } from '@mui/material';
import { alpha, useTheme } from '@mui/material/styles';
import { useThemeMode } from '@shared/theme/ThemeContext';
import { darkTokens } from '@shared/theme';

import uhd from '@assets/images/media-badges/4k.svg';
import hd from '@assets/images/media-badges/hd.svg';
import fhd from '@assets/images/media-badges/fhd.svg';
import dci2k from '@assets/images/media-badges/2k.svg';
import eightK from '@assets/images/media-badges/8k.svg';
import hdr from '@assets/images/media-badges/hdr.svg';
import hdr10Plus from '@assets/images/media-badges/hdr10-plus.svg';
import sdr from '@assets/images/media-badges/sdr.svg';
import tenBit from '@assets/images/media-badges/10-bit.svg';
import ds4k from '@assets/images/media-badges/ds4k.svg';
import hevc from '@assets/images/media-badges/hevc.svg';
import imaxEnhanced from '@assets/images/media-badges/imax-enhanced.svg';
import imax from '@assets/images/media-badges/imax.svg';
import dolbyVision from '@assets/images/media-badges/dolby-vision.svg';
import dolbyAtmos from '@assets/images/media-badges/dolby-atmos.svg';
import dolbyDigital from '@assets/images/media-badges/dolby-digital.svg';
import dolbyDigitalPlus from '@assets/images/media-badges/dolby-digital-plus.svg';
import h264 from '@assets/images/media-badges/h264.svg';
import av1 from '@assets/images/media-badges/av1.svg';
import dtsX from '@assets/images/media-badges/dts-x.svg';
import uhdSvg from '@assets/images/media-badges/4k.svg?raw';
import hdrSvg from '@assets/images/media-badges/hdr.svg?raw';
import sdrSvg from '@assets/images/media-badges/sdr.svg?raw';
import tenBitSvg from '@assets/images/media-badges/10-bit.svg?raw';
import imaxEnhancedSvg from '@assets/images/media-badges/imax-enhanced.svg?raw';
import dolbyVisionSvg from '@assets/images/media-badges/dolby-vision.svg?raw';
import dolbyAtmosSvg from '@assets/images/media-badges/dolby-atmos.svg?raw';
import dolbyDigitalSvg from '@assets/images/media-badges/dolby-digital.svg?raw';
import av1Svg from '@assets/images/media-badges/av1.svg?raw';

const logos = {
  '4K': uhd,
  UHD: uhd,
  '1080p': fhd,
  FHD: fhd,
  '2K': dci2k,
  '8K': eightK,
  '720p': hd,
  HD: hd,
  HDR: hdr,
  'HDR10+': hdr10Plus,
  SDR: sdr,
  '10-bit': tenBit,
  DS4K: ds4k,
  HEVC: hevc,
  'H.265': hevc,
  'IMAX Enhanced': imaxEnhanced,
  IMAX: imax,
  DV: dolbyVision,
  ATMOS: dolbyAtmos,
  'Dolby Digital': dolbyDigital,
  'Dolby Digital Plus': dolbyDigitalPlus,
  'H.264': h264,
  AV1: av1,
  'DTS:X': dtsX,
};

const monochromeArtwork = new Set([dci2k, eightK, imax, hdr10Plus, dolbyDigitalPlus]);
const themeArtwork = new Map([
  [uhd, uhdSvg], [hdr, hdrSvg], [sdr, sdrSvg], [tenBit, tenBitSvg],
  [imaxEnhanced, imaxEnhancedSvg], [dolbyVision, dolbyVisionSvg],
  [dolbyAtmos, dolbyAtmosSvg], [dolbyDigital, dolbyDigitalSvg],
]);
export const hasMediaArtwork = label => Boolean(logos[label]);

export default function MediaFormatBadge({ label, plain = false, onDark = false }) {
  const activeTheme = useThemeMode();
  const T = onDark ? darkTokens : activeTheme.T;
  const mode = onDark ? 'dark' : activeTheme.mode;
  const theme = useTheme();
  const logo = logos[label];
  const source = React.useMemo(() => {
    if (logo === av1) {
      return `data:image/svg+xml,${encodeURIComponent(av1Svg.replace('<svg ', `<svg fill="${T.text}" `))}`;
    }
    const svg = themeArtwork.get(logo);
    if (mode !== 'light' || !svg) return logo;
    // Theme the source's currentColor lettering without changing its paths or gradients.
    return `data:image/svg+xml,${encodeURIComponent(svg.replace(/:root\s*\{\s*color:[^;]+;/, `:root{color:${T.text};`))}`;
  }, [logo, mode, T.text]);
  return (
    <Box component="span" sx={{
      display: 'inline-flex', alignItems: 'center', px: plain ? 0 : 1, py: 0.5,
      borderRadius: 1, maxWidth: '100%', minWidth: 0,
      bgcolor: plain ? 'transparent' : T.mediaCardBg,
      border: plain ? 'none' : `1px solid ${alpha(T.text, 0.16)}`,
    }}>
      {logo ? <Box component="img" src={source} alt={label} title={label} decoding="async"
        sx={{ width: 'auto', maxWidth: theme.spacing(12),
          height: theme.spacing(logo === fhd ? 5 : logo === h264 || logo === av1 ? 4.5 : 3.5),
          objectFit: 'contain', flexShrink: 0,
          ...(mode === 'dark' && monochromeArtwork.has(logo) && { filter: 'brightness(0) invert(1)' }) }} /> : (
        <Typography component="span" variant="caption"
        sx={{ color: T.text, fontWeight: 700, overflowWrap: 'anywhere', minWidth: 0 }}>
        {label}
        </Typography>
      )}
    </Box>
  );
}
