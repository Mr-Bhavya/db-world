import React, { useState } from 'react';
import { createRoot } from 'react-dom/client';
import { Box, Button, CssBaseline, ThemeProvider, Typography, createTheme } from '@mui/material';
import { ThemeTokensProvider, useThemeMode } from './shared/theme/ThemeContext';
import { darkTokens } from './shared/theme';
import TechBadgeRow from './features/cinema/screens/RecordDetailPage/shared/TechBadgeRow';
import MediaInfoDialog from './features/cinema/screens/RecordDetailPage/MediaInfoDialog';
import DownloadSheet from './features/cinema/screens/RecordDetailPage/DownloadSheet';
import { PlayerMediaInfoSheet, webAudioTracks, webTextTracks } from './features/cinema/player/hybrid/DbWorldVideoPlayer';

const file = {
  mediaFileId: 'preview-file',
  general: { fileName: 'Film.1080p.DS4K.IMAX.mkv', format: 'Matroska', fileSize: '8 GB', duration: 7200,
    overallBitrate: '9.20 Mb/s', encodedApplication: 'mkvmerge', encodedLibrary: 'libmatroska' },
  video: { resolution: '1920x804', format: 'HEVC', bitDepth: 10, hdrDetails: 'HDR10+',
    bitRate: 8500000, bitRateMode: 'VBR', maximumBitRate: 10000000, frameRate: 23.976,
    colourRange: 'Limited', colourPrimaries: 'BT.2020', colorSpace: 'YUV', chromaSubsampling: '4:2:0',
    transferCharacteristics: 'PQ', matrixCoefficients: 'BT.2020 non-constant',
    masteringDisplayPrimaries: 'Display P3', masteringDisplayLuminance: 'min: 0.005, max: 1000 cd/m2',
    maxCLL: 1000, maxFALL: 400 },
  audio: [{ language: 'Hindi', format: 'E-AC-3 with Dolby Atmos', channels: 6, channelLayout: '5.1',
    bitRate: '640 kb/s', samplingRate: 48000, defaultFlag: true }],
  subtitle: [{ language: 'English', format: 'UTF-8', forced: false, defaultFlag: false }],
};
const smallerFile = {
  mediaFileId: 'preview-small-file',
  general: { fileName: 'Film.720p.mkv', format: 'Matroska', fileSize: '1.6 GB', duration: 7200 },
  video: { resolution: '1280x720', format: 'AVC', bitDepth: 8, hdrDetails: 'SDR', bitRate: 1500000 },
  audio: [{ language: 'Hindi', format: 'AAC', channels: 2, bitRate: '128 kb/s' }],
  subtitle: [{ language: 'English', format: 'UTF-8' }],
};
const files = [file, smallerFile];
const episode = {
  seasonNumber: 1, episodeNumber: 3, available: true,
  tmdb: { name: 'The arrival', airDate: '2026-10-03', runtime: 48,
    overview: "An unexpected visitor brings news that changes the crew's plans for the journey ahead." },
};
const episodeFiles = files.map((item, index) => ({
  ...item, mediaFileId: `preview-episode-${index}`,
  general: { ...item.general, fileName: `Series.S01E03.${index === 0 ? '1080p.HEVC' : '720p.AVC'}.mkv`,
    duration: 2880, fileSize: index === 0 ? '2.8 GB' : '700 MB' },
}));
const playerFile = {
  ...file,
  video: { ...file.video, encodingSettings: 'cabac=1 / ref=2 / deblock=1:-1:-1 / analyse=0x1:0x111 / me=esa / subme=9 / psy=1 / psy_rd=1.00:0.00 / mixed_ref=1 / me_range=24 / chroma_me=1 / trellis=2 / 8x8dct=1 / cqm=0 / deadzone=21,11 / fast_pskip=1 / chroma_qp_offset=-2 / threads=12 / sliced_threads=0 / nr=0 / decimate=1 / interlaced=0 / bluray_compat=0 / constrained_intra=0 / bframes=8 / b_pyramid=2 / b_adapt=2 / b_bias=0 / direct=3 / weightb=1 / open_gop=0 / weightp=2 / keyint=250 / keyint_min=25 / scenecut=40 / intra_refresh=0 / rc_lookahead=60 / rc=crf / mbtree=1 / crf=18.0 / qcomp=0.60 / qpmin=0 / qpmax=69 / qpstep=4 / ip_ratio=1.40 / aq=1:1.00' },
  subtitle: [...file.subtitle, { language: 'Hindi', format: 'UTF-8', forced: false }],
};
const audio = webAudioTracks(playerFile.audio);
const subtitles = webTextTracks(playerFile.subtitle);

function Check() {
  const { mode, toggleMode, T } = useThemeMode();
  const [open, setOpen] = useState(true);
  const [layout, setLayout] = useState('details');
  const show = value => { setLayout(value); setOpen(true); };
  return <ThemeProvider theme={createTheme({ palette: { mode } })}>
    <CssBaseline />
    <Box component="main" sx={{ p: 3, bgcolor: T.bg, color: T.text, minHeight: '100dvh' }}>
      <Typography component="h1" variant="h3" sx={{ mb: 3 }}>Media artwork</Typography>
      <Box sx={{ display: 'flex', gap: 2, flexWrap: 'wrap', mb: 3 }}>
        <Button onClick={toggleMode}>Switch theme</Button>
        <Button onClick={() => show('details')}>File details</Button>
        <Button onClick={() => show('download')}>Download tags</Button>
        <Button onClick={() => show('episode')}>TV episode example</Button>
        <Button onClick={() => show('player')}>Player info</Button>
        <Button onClick={() => show('playerDesktop')}>Desktop player info</Button>
      </Box>
      <Box sx={{ bgcolor: darkTokens.mediaSheetBg, p: 2, mb: 3 }}>
        <Typography component="h2" variant="h6" sx={{ mb: 1, color: darkTokens.text }}>Hero tags</Typography>
        <TechBadgeRow layout="hero" files={[{ ...file, video: { ...file.video, bitDepth: 8 } }]} />
        <Box sx={{ mt: 2 }}>
          <TechBadgeRow layout="hero" files={[{ video: { format: 'AVC', bitDepth: 8 } }]} />
        </Box>
        <Box sx={{ mt: 2 }}>
          <TechBadgeRow layout="hero" files={[{ video: { format: 'AV1', bitDepth: 8 } }]} />
        </Box>
      </Box>
      {files.map(item => <Box key={item.mediaFileId} sx={{ mb: 3 }}>
        <Typography component="h2" variant="h6" sx={{ mb: 1 }}>
          {item === file ? 'Higher-quality file' : 'Smaller file'}
        </Typography>
        <TechBadgeRow files={[item]} layout="download" />
      </Box>)}
      {layout === 'details' && <MediaInfoDialog open={open} onClose={() => setOpen(false)} file={file} />}
      {layout === 'download' && <DownloadSheet open={open} onClose={() => setOpen(false)} files={files} heading="Download film" />}
      {layout === 'episode' && <DownloadSheet open={open} onClose={() => setOpen(false)} files={episodeFiles}
        heading="Episode 3" subheading="Sample series | Season 1" episode={episode} />}
      {['player', 'playerDesktop'].includes(layout) && <Box sx={{ position: 'fixed', inset: 0, bgcolor: T.cinemaBg, color: darkTokens.text, zIndex: 1402 }}>
        <PlayerMediaInfoSheet open={open} onClose={() => { setOpen(false); setLayout('details'); }} hasHover={layout === 'playerDesktop'}
          pos={{ left: 16, top: 24, width: 680 }}
          variants={[]} info={playerFile} audioTracks={audio} textTracks={subtitles} curAudio={0} curText={-1} />
      </Box>}
    </Box>
  </ThemeProvider>;
}
const root = createRoot(document.getElementById('root'));
root.render(<ThemeTokensProvider><Check /></ThemeTokensProvider>);
if (import.meta.hot) import.meta.hot.dispose(() => root.unmount());
