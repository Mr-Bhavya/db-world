import React from 'react';
import { Box, Tab, Tabs, Typography } from '@mui/material';
import CommonServices from '@shared/services/CommonServices';
import { getAudioChannelLabel, getHdrTags, getQuality, objectAudioTag } from './helpers';
import { audioSourceLabel, fileSpecs, mbps, sourceSpecs, toBridgeRows, videoSpecs } from '../player/hybrid/mediaSpecs';

const present = rows => rows.filter(([, value]) => value != null && value !== '' && value !== 'N/A');
const bitrate = value => mbps(value) || (typeof value === 'string' ? value.trim() : null);
const withUnit = (value, unit) => value != null && value !== ''
  ? (Number.isFinite(Number(value)) ? `${value} ${unit}` : value) : null;
const duration = value => Number.isFinite(Number(value)) && Number(value) > 0
  ? CommonServices.formatDuration(Number(value)) : null;
const flag = value => {
  const text = String(value).toLowerCase();
  if (['true', 'yes', '1'].includes(text)) return 'Yes';
  if (['false', 'no', '0'].includes(text)) return 'No';
  return null;
};

export function mediaInfoSections(file) {
  const g = file?.general ?? {};
  const v = file?.video ?? {};
  const sections = [
    { title: 'General', rows: present([
      ...fileSpecs(file, { diagnostics: true }).filter(([label]) => label !== 'Encoder'),
      ['Bitrate mode', g.overallBitrateMode],
      ['Video tracks', g.videoCount], ['Audio tracks', g.audioCount], ['Subtitle tracks', g.textCount],
      ['Encoding application', g.encodedApplication], ['Encoding library', g.encodedLibrary],
      ['Encoding settings', g.encodingSettings], ...sourceSpecs(file),
    ]) },
    { title: 'Video', rows: present([
      ...videoSpecs(file).filter(([label]) => !['Colour', 'Bitrate'].includes(label)),
      ['Bitrate', bitrate(v.bitRate)], ['Bitrate mode', v.bitRateMode],
      ['Maximum bitrate', bitrate(v.maximumBitRate)], ['Minimum bitrate', bitrate(v.minimumBitRate)],
      ['Codec ID', v.codecID], ['Duration', v.duration], ['Frame count', v.frameCount],
      ['Original frame rate', withUnit(v.originalFrameRate, 'fps')],
      ['Color space', v.colorSpace], ['Color range', v.colourRange], ['Color primaries', v.colourPrimaries],
      ['Chroma subsampling', v.chromaSubsampling], ['Matrix coefficients', v.matrixCoefficients],
      ['Mastering display primaries', v.masteringDisplayPrimaries],
      ['Mastering display luminance', v.masteringDisplayLuminance],
      ['MaxCLL', withUnit(v.maxCLL, 'cd/m2')], ['MaxFALL', withUnit(v.maxFALL, 'cd/m2')],
      ['Pixel aspect ratio', v.pixelAspectRatio], ['Scan type', v.scanType], ['Scan order', v.scanOrder],
      ['Rotation', withUnit(v.rotation, 'degrees')], ['Compression', v.compressionMode],
      ['Encoding library', v.encodedLibrary], ['Encoding settings', v.encodingSettings],
    ]) },
    ...(file?.audio ?? []).map((track, index) => ({
      title: `Audio ${index + 1}`,
      rows: present([
        ['Language', track.language], ['Codec', track.format], ['Channels', getAudioChannelLabel(track)],
        ['Channel layout', track.channelLayout],
        ['Bitrate', track.bitRate], ['Bitrate mode', track.bitRateMode],
        ['Sample rate', withUnit(track.samplingRate, 'Hz')],
        ['Codec ID', track.codecID], ['Profile', track.formatProfile],
        ['Bit depth', withUnit(track.bitDepth, 'bits')], ['Compression', track.compressionMode],
        ['Duration', duration(track.duration)], ['Delay', withUnit(track.delay, 'ms')],
        ['Default', flag(track.defaultFlag)], ['Forced', flag(track.forced)],
        ['Encoding library', track.encodedLibrary],
        ['Title', track.title], ['Source', audioSourceLabel(file, index)], ['Stream size', track.size],
      ]),
    })),
    ...(file?.subtitle ?? []).map((track, index) => ({
      title: `Subtitle ${index + 1}`,
      rows: present([
        ['Language', track.language], ['Format', track.format], ['Title', track.title],
        ['Codec ID', track.codecID], ['Bitrate', track.bitRate], ['Frame count', track.frameCount],
        ['Duration', duration(track.duration)], ['Stream size', track.size],
        ['Default', flag(track.defaultFlag)], ['Forced', flag(track.forced)],
      ]),
    })),
  ];
  return sections.filter(section => section.rows.length);
}

const colorLabels = new Set(['Transfer', 'HDR format', 'Color space', 'Color range', 'Color primaries',
  'Chroma subsampling', 'Matrix coefficients', 'Mastering display primaries', 'Mastering display luminance', 'MaxCLL', 'MaxFALL']);
const videoPriority = ['Resolution', 'Codec', 'Profile', 'Bit depth', 'Frame rate', 'Bitrate',
  'Bitrate mode', 'Maximum bitrate', 'Minimum bitrate'];

export function displayMediaInfoSections(sections) {
  return sections.flatMap(section => {
    if (section.title !== 'Video') return [section];
    const colors = section.rows.filter(([label]) => colorLabels.has(label));
    const main = section.rows.filter(([label]) => !colorLabels.has(label));
    const ordered = [...videoPriority.flatMap(label => main.filter(([name]) => name === label)),
      ...main.filter(([label]) => !videoPriority.includes(label))];
    return [
      ...(ordered.length ? [{ ...section, rows: ordered }] : []),
      ...(colors.length ? [{ title: 'Color and HDR', rows: colors }] : []),
    ];
  });
}

export function mediaInfoOverview(file) {
  const v = file?.video ?? {};
  const quality = getQuality(v, file?.general?.fileName);
  const qualityName = { '1080p': 'Full HD', '720p': 'HD', '4K': '4K Ultra HD',
    '8K': '8K Ultra HD', '1440p': 'QHD' }[quality] || (quality === 'Unknown' ? null : quality);
  const hdr = getHdrTags(v.hdrDetails, file?.general?.fileName).map(tag => tag === 'DV' ? 'Dolby Vision' : tag);
  const frameRate = Number(v.frameRate);
  return {
    quality: qualityName,
    geometry: [v.resolution?.replace(/[x×]/i, ' x '),
      frameRate > 0 && Number.isFinite(frameRate) ? `${frameRate} fps` : null].filter(Boolean).join(' | '),
    color: [Number(v.bitDepth) > 0 ? `${v.bitDepth}-bit color` : null, ...hdr].filter(Boolean).join(' | '),
    hdr: hdr.length > 0,
    audio: (file?.audio ?? []).map(track => {
      const type = getAudioChannelLabel(track);
      const object = objectAudioTag([track]);
      return { language: track.language || track.title || 'Audio track',
        detail: [type, object === 'ATMOS' ? 'Dolby Atmos' : object].filter(Boolean).join(' | ') };
    }),
    subtitles: (file?.subtitle ?? []).map(track => ({
      language: track.language || track.title || 'Subtitle track',
      detail: /utf|text|srt|ass|ssa|webvtt|subrip/i.test(track.format || '') ? 'Text subtitles' : track.format,
    })),
  };
}

export function nativeMediaInfoSections(file) {
  const sections = mediaInfoSections(file);
  if (!sections.length) return [];
  const overview = mediaInfoOverview(file);
  const overviewRows = present([
    ['Picture quality', overview.quality], ['Picture', overview.geometry], ['Color', overview.color],
    ['Sound', overview.audio.map(track => [track.language, track.detail].filter(Boolean).join(': ')).join(', ')],
    ['Subtitles', overview.subtitles.map(track => [track.language, track.detail].filter(Boolean).join(': ')).join(', ')],
  ]);
  return [
    ...(overviewRows.length ? [{ title: 'Overview', rows: toBridgeRows(overviewRows) }] : []),
    ...displayMediaInfoSections(sections).map(section => ({ title: section.title, rows: toBridgeRows(section.rows) })),
  ];
}

export default function MediaInfoDetails({ file, sections = mediaInfoSections(file), tokens: T, scale = 1, navigation = false }) {
  const id = React.useId();
  const [selected, setSelected] = React.useState('Overview');
  const scrollRef = React.useRef(null);
  const displayed = displayMediaInfoSections(sections);
  const active = displayed.some(section => section.title === selected) ? selected : 'Overview';
  React.useEffect(() => {
    if (scrollRef.current) scrollRef.current.scrollTop = 0;
  }, [active]);
  const overview = mediaInfoOverview(file);
  const rows = values => (
    <Box component="dl" sx={{ m: 0, display: 'grid',
      gridTemplateColumns: { xs: 'minmax(0, 1fr)', sm: 'repeat(2, minmax(0, 1fr))' }, columnGap: 3 }}>
      {values.map(([label, value]) => (
        label === 'Encoding settings' ? <Box component="div" key={label} sx={{ gridColumn: '1 / -1', py: 1 }}>
          <Typography component="dt" sx={{ fontSize: 'inherit', color: T.textMuted }}>{label}</Typography>
          <Box component="dd" sx={{ m: 0 }}><Box component="details" sx={{ color: T.text }}>
            <Box component="summary" sx={{ cursor: 'pointer', py: 1, fontWeight: 600,
              '&:focus-visible': { outline: theme => `${theme.spacing(0.25)} solid ${T.teal}`, outlineOffset: theme => theme.spacing(0.25) } }}>
              Show full settings
            </Box>
            <Box component="pre" tabIndex={0} aria-label="Full encoding settings"
              sx={{ m: 0, p: 1.5, boxSizing: 'border-box', maxHeight: theme => theme.spacing(24), overflow: 'auto',
                whiteSpace: 'pre-wrap', overflowWrap: 'anywhere', fontSize: 'inherit',
                bgcolor: T.mediaCardBg, borderRadius: 1 }}>{String(value).replace(/ \/ /g, '\n')}</Box>
          </Box></Box>
        </Box> : <Box key={label} sx={{ display: 'grid',
          gridTemplateColumns: navigation ? 'minmax(0, 1fr)' : 'minmax(0, 0.9fr) minmax(0, 1.1fr)',
          gap: 1.5, py: 1, minWidth: 0, borderBottom: 1, borderColor: T.border }}>
          <Typography component="dt" sx={{ fontSize: 'inherit', color: T.textMuted, overflowWrap: 'anywhere' }}>{label}</Typography>
          <Typography component="dd" sx={{ m: 0, fontSize: 'inherit', color: T.text, overflowWrap: 'anywhere',
            fontWeight: videoPriority.includes(label) ? 600 : 400, fontVariantNumeric: 'tabular-nums' }}>{value}</Typography>
        </Box>
      ))}
    </Box>
  );
  const trackSummary = (title, tracks, empty) => (
    <Box>
      <Typography component="h3" variant="body2" sx={{ color: T.textMuted, mb: 0.5 }}>{title}</Typography>
      {tracks.length ? tracks.map((track, index) => (
        <Box key={index}>
          <Typography sx={{ fontSize: 'inherit', color: T.text, fontWeight: 600, overflowWrap: 'anywhere' }}>{track.language}</Typography>
          {track.detail && <Typography sx={{ fontSize: 'inherit', color: T.textMuted, overflowWrap: 'anywhere' }}>{track.detail}</Typography>}
        </Box>
      )) : <Typography sx={{ fontSize: 'inherit', color: T.textMuted }}>{empty}</Typography>}
    </Box>
  );
  if (!sections.length) return <Typography sx={{ color: T.textMuted }}>No media details available.</Typography>;
  const overviewContent = (
      <Box sx={{ py: 2, borderBottom: 1, borderColor: T.border }}>
        <Box sx={{ display: 'grid', gridTemplateColumns: { xs: 'minmax(0, 1fr)', sm: 'minmax(0, 1.15fr) minmax(0, 1fr)' },
          columnGap: 3, rowGap: 2 }}>
          <Box>
            <Typography variant="body2" sx={{ color: T.textMuted }}>Picture quality</Typography>
            <Typography component="h3" variant={overview.quality ? navigation ? 'h4' : 'h3' : 'h6'}
              sx={{ my: 0.5, fontWeight: 700, color: T.text }}>{overview.quality || 'Quality not reported'}</Typography>
            {overview.geometry && <Typography sx={{ fontSize: 'inherit', color: T.textMuted }}>{overview.geometry}</Typography>}
            {overview.color && <Typography sx={{ fontSize: 'inherit', color: T.text }}>{overview.color}</Typography>}
          </Box>
          <Box sx={{ display: 'grid', gridTemplateColumns: { xs: 'repeat(2, minmax(0, 1fr))', sm: 'minmax(0, 1fr)' }, gap: 2 }}>
            {trackSummary('Sound', overview.audio, 'No audio tracks reported')}
            {trackSummary('Subtitles', overview.subtitles, 'No subtitles reported')}
          </Box>
        </Box>
        {overview.hdr && <Typography variant="caption" component="p" sx={{ color: T.textMuted, mt: 1.5, mb: 0 }}>
          HDR playback depends on your screen and player.
        </Typography>}
      </Box>
  );
  const sectionContent = section => (
    <Box component="section" key={section.title} sx={{ py: 1.5 }}>
      <Typography component="h4" variant="h6" sx={{ mb: 0.5, color: T.text, fontWeight: 700 }}>
        {section.title}{section.status ? ` (${section.status})` : ''}
      </Typography>
      {section.note && <Typography sx={{ fontSize: 'inherit', color: T.textMuted }}>{section.note}</Typography>}
      {rows(section.rows)}
    </Box>
  );
  if (navigation) {
    const panels = [{ title: 'Overview' }, ...displayed];
    return <Box sx={{ color: T.text, display: 'flex', flexDirection: 'column', height: '100%', minHeight: 0,
      fontSize: theme => `calc(${theme.typography.body2.fontSize} * ${scale})` }}>
      <Tabs value={active} onChange={(_, value) => setSelected(value)} variant="scrollable" scrollButtons="auto"
        allowScrollButtonsMobile aria-label="Media info sections"
        slotProps={{ scrollButtons: { component: 'button', type: 'button', 'aria-label': 'Scroll media sections' } }}
        sx={{ flexShrink: 0, borderBottom: 1, borderColor: T.border,
          '& .MuiTabs-indicator': { bgcolor: T.teal },
          '& .MuiTabScrollButton-root': { color: T.text, bgcolor: 'transparent', border: 0,
            '&:hover': { bgcolor: T.mediaCardBg } },
          '& .MuiTab-root': { color: T.textMuted, textTransform: 'none', fontWeight: 600 },
          '& .MuiTab-root.Mui-selected': { color: T.text },
          '& .Mui-focusVisible': { outline: theme => `${theme.spacing(0.25)} solid ${T.teal}`, outlineOffset: theme => theme.spacing(-0.25) } }}>
        {panels.map((section, index) => <Tab key={section.title} value={section.title}
          label={`${section.title}${section.status ? ` (${section.status})` : ''}`}
          id={`${id}-tab-${index}`} aria-controls={`${id}-panel-${index}`} />)}
      </Tabs>
      <Box ref={scrollRef} sx={{ flex: 1, minHeight: 0, overflowY: 'auto', overflowX: 'hidden', px: 2, pb: 2 }}>
        {panels.map((section, index) => <Box key={section.title} role="tabpanel" hidden={active !== section.title}
          id={`${id}-panel-${index}`} aria-labelledby={`${id}-tab-${index}`} tabIndex={0}>
          {section.title === 'Overview' ? overviewContent : sectionContent(section)}
        </Box>)}
      </Box>
    </Box>;
  }
  return (
    <Box sx={{ color: T.text, fontSize: theme => `calc(${theme.typography.body2.fontSize} * ${scale})` }}>
      {overviewContent}
      <Typography component="h3" variant="h6" sx={{ pt: 2, color: T.text, fontWeight: 700 }}>All file details</Typography>
      {displayed.map(sectionContent)}
    </Box>
  );
}
