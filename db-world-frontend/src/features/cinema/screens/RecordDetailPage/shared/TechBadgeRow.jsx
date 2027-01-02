import React, { useMemo } from 'react';
import { Box, Typography } from '@mui/material';
import { useT } from '@shared/theme/ThemeContext';

import { getQuality, getCodec, getHdrTags, getSourceTags, objectAudioTag, qualityRank } from '../../../media/helpers';
import MediaFormatBadge, { hasMediaArtwork } from '../../../media/MediaFormatBadge';

/**
 * "What do I actually get if I press play": resolution, HDR, object audio, codec.
 * Derived from the best file on the record rather than any one variant, so a title with
 * a 4K and a 1080p copy advertises the 4K.
 *
 * The age rating used to ride along here and no longer does: it describes the title, not
 * the file, and among the tech badges a bare "A" read as one more technical tag. It now
 * sits in the hero's meta row as CertBadge, with a key of its own.
 */

export default function TechBadgeRow({ files = [], sx, layout = 'tags' }) {
  const T = useT();
  const specs = useMemo(() => {
    if (!files?.length) return null;

    // Rank on quality alone: a 4K HDR copy and a 4K SDR copy are the same tier,
    // and the HDR/codec tags below are read off whichever wins.
    const best = files.reduce((winner, file) => {
      const q = getQuality(file?.video, file?.general?.fileName);
      return !winner || qualityRank(q) < qualityRank(winner.quality)
        ? { file, quality: q }
        : winner;
    }, null);

    if (!best) return null;

    const { file, quality } = best;
    const video = file?.video ?? {};
    const [width, height] = String(video.resolution || '').split(/[x×]/i).map(Number);
    const displayWidth = Number(video.displayWidth || video.width || width);
    const displayHeight = Number(video.displayHeight || video.height || height);
    const range = [video.hdrDetails, video.transferCharacteristics, file?.general?.fileName].filter(Boolean).join(' ');
    const hdrTags = getHdrTags(
      video.hdrDetails ?? video.hdrFormat ?? video.hdrFormatCompatibility,
      file?.general?.fileName,
    );
    if (/\bHLG\b|ARIB STD-B67/i.test(range)) hdrTags.push('HLG');
    if (!hdrTags.length && /\bSDR\b/i.test(range)) hdrTags.push('SDR');
    const audioCodecs = (file?.audio ?? []).map(track => {
      const format = [track.format, track.formatCommercial, track.commercialName].filter(Boolean).join(' ');
      if (/true[\s-]?hd|\bmlp\b/i.test(format)) return 'TrueHD';
      if (/dts[\s-]?hd/i.test(format)) return 'DTS-HD';
      if (/dts/i.test(format)) return /dts[\s:-]?x/i.test(format) ? null : 'DTS';
      if (/dolby digital plus|e-?ac-?3|\bddp\b|\bdd\+/i.test(format)) return 'Dolby Digital Plus';
      if (/dolby digital|\bac-?3\b/i.test(format)) return 'Dolby Digital';
      return null;
    }).filter(Boolean);
    return {
      quality: displayWidth === 2048 && displayHeight > 0 && displayHeight <= 1080
        ? '2K' : quality === 'Unknown' ? null : quality,
      hdrTags,
      codec: getCodec(file?.video?.format),
      objectAudio: objectAudioTag(file?.audio),
      bitDepth: Number(file?.video?.bitDepth) > 0 && Number(file.video.bitDepth) !== 8
        ? `${file.video.bitDepth}-bit` : null,
      presentation: file?.technicalInfo?.presentationTags
        ?? getSourceTags(file?.general?.fileName).filter(tag => ['DS4K', 'IMAX'].includes(tag)),
      audioCodecs,
    };
  }, [files]);

  const hasAnything = specs?.quality || specs?.hdrTags?.length || specs?.codec || specs?.objectAudio
    || specs?.bitDepth || specs?.presentation?.length || specs?.audioCodecs?.length;
  if (!hasAnything) return null;
  const labels = [...new Set([specs?.quality, ...(specs?.hdrTags || []), specs?.bitDepth,
    ...(specs?.presentation || []), ...(specs?.audioCodecs || []), specs?.objectAudio,
    specs?.codec === 'H.265' ? 'HEVC' : specs?.codec].filter(Boolean))];
  if (layout === 'download') {
    const artwork = labels.filter(hasMediaArtwork);
    const other = labels.filter(label => !hasMediaArtwork(label));
    return <Box sx={sx}>
      {artwork.length > 0 && <Box sx={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: 1.5 }}>
        {artwork.map(label => <MediaFormatBadge key={label} label={label} plain />)}
      </Box>}
      {other.length > 0 && <Typography variant="body2" sx={{ mt: artwork.length ? 1 : 0, color: T.textMuted, overflowWrap: 'anywhere' }}>
        Other formats: {other.join(', ')}
      </Typography>}
    </Box>;
  }

  return (
    <Box sx={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: 1.5, ...sx }}>
      {labels.map(label => <MediaFormatBadge key={label} label={label} plain={layout === 'hero'} onDark={layout === 'hero'} />)}
    </Box>
  );
}
