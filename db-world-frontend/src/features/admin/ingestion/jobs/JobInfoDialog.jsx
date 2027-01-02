import React, { useMemo, useState } from 'react';
import {
  Alert,
  Box,
  Chip,
  CircularProgress,
  DialogContent,
  DialogTitle,
  Divider,
  IconButton,
  LinearProgress,
  Stack,
  Typography,
  Button,
  Tabs,
  Tab,
  Tooltip,
  useTheme,
} from '@mui/material';
import {
  CloseRounded,
  ContentCopyRounded,
  HourglassBottomRounded,
  InfoOutlined,
  LinkRounded,
  MovieRounded,
  PlaylistPlayRounded,
  SettingsRounded,
  SpeedRounded,
  ArticleOutlined,
  DownloadRounded,
  RefreshRounded,
} from '@mui/icons-material';
import { useQuery } from '@tanstack/react-query';
import SheetDialog from '@shared/components/SheetDialog';
import { notify } from '@shared/notify';
import CommonServices from '@shared/services/CommonServices';
import { useT } from '@shared/theme';
import { adminSurface } from '@features/admin/adminUi';
import { formatBytes, formatSize, formatDurationMs, formatEta, formatSpeed } from '../utils/format';
import { getJobDetails } from '../services/ingestionApi';
import LogViewerDrawer from './LogViewerDrawer';
import { resolveJobDetails } from './jobDetails';
import { downloadJobReport, useJobReport } from './useJobReport';
import { injectLogTheme } from '../utils/logTheme';

function DetailCard({ icon: Icon, title, children, T, S }) {
  return (
    <Box sx={{ borderRadius: 2.5, border: `1px solid ${S.border}`, bgcolor: S.inset, overflow: 'hidden' }}>
      <Stack direction="row" alignItems="center" spacing={0.8} sx={{ px: 1.25, py: 0.9, borderBottom: `1px solid ${S.divider}` }}>
        <Icon sx={{ fontSize: 17, color: T.teal }} />
        <Typography variant="subtitle2" fontWeight={800}>{title}</Typography>
      </Stack>
      <Box sx={{ p: 1.25 }}>{children}</Box>
    </Box>
  );
}

function Fact({ label, children }) {
  return (
    <Box sx={{ display: 'grid', gridTemplateColumns: 'minmax(7.5rem, 0.55fr) minmax(0, 1fr)', gap: 1, py: 0.35 }}>
      <Typography variant="caption" color="text.secondary">{label}</Typography>
      <Typography variant="caption" fontWeight={650} sx={{ minWidth: 0, overflowWrap: 'anywhere' }}>{children ?? 'Unavailable'}</Typography>
    </Box>
  );
}

function valueLabel(value) {
  if (value == null || value === '') return 'Unavailable';
  return typeof value === 'boolean' ? (value ? 'Yes' : 'No') : value;
}

export default function JobInfoDialog({ job, open, onClose }) {
  const T = useT();
  const theme = useTheme();
  const S = adminSurface(T);
  const [tab, setTab] = useState('overview');
  const { data, isLoading, error, refetch } = useQuery({
    queryKey: ['ingestion-job-details', job?.jobId],
    queryFn: () => getJobDetails(job.jobId),
    enabled: Boolean(open && job?.jobId),
    refetchInterval: query => open && !resolveJobDetails(query.state.data, job).terminal ? 5_000 : false,
  });
  const report = useJobReport(job?.jobId, open);

  const refresh = () => {
    void refetch();
    void report.refetch();
  };

  const downloadReport = () => {
    try {
      const html = injectLogTheme(report.data, { isDark: theme.palette.mode === 'dark', T, padding: 10 });
      downloadJobReport(html, job.jobId);
    } catch (error) {
      notify.error(error?.message || 'Failed to download job report');
    }
  };

  const { live, params, transfer, terminal, isDownloading } = resolveJobDetails(data, job);
  const progress = live.progress || {};
  const percent = ['SUCCESS', 'COMPLETED'].includes(live.status) ? 100
    : Math.min(100, Math.max(0, Number(live.overallPercent ?? progress.percent ?? 0)));
  const paused = live.status === 'PAUSED' || progress.phase === 'aria2-paused';
  const isYoutube = live.sourceType === 'YOUTUBE';
  const files = Array.isArray(live.files) ? live.files : [];
  const sourceName = useMemo(() => {
    if (!params.uri) return 'No external URL';
    try {
      const url = new URL(params.uri);
      return url.host || params.uri;
    } catch {
      return params.uri;
    }
  }, [params.uri]);

  const copy = async (label, value) => {
    if (!value) return;
    const result = await CommonServices.handleCopy(value, { enableFallback: true, showToast: false });
    notify[result?.success ? 'success' : 'error'](`${label} ${result?.success ? 'copied' : 'copy failed'}`);
  };

  return (
    <SheetDialog open={open} onClose={onClose} fullWidth maxWidth="md"
      contentSx={{ display: 'flex', flexDirection: 'column', flex: 1, minHeight: 0, overflow: 'hidden' }}
      PaperProps={{ sx: { bgcolor: S.card, backgroundImage: 'none', height: '85vh' } }}>
      <DialogTitle sx={{ px: { xs: 1.5, sm: 3 }, py: 1.5, borderBottom: `1px solid ${S.divider}` }}>
        <Stack direction="row" spacing={{ xs: 0.5, sm: 1 }} alignItems="center">
          <InfoOutlined sx={{ color: T.teal, flexShrink: 0 }} />
          <Box minWidth={0} flex={1}>
            <Typography fontWeight={850} noWrap>Job details</Typography>
            <Typography variant="caption" color="text.secondary" noWrap sx={{ display: 'block' }}>
              {live.fileName || live.jobId}
            </Typography>
          </Box>
          <Stack direction="row" spacing={0} flexShrink={0}>
            <Tooltip title="Refresh job details and report">
              <span>
                <IconButton aria-label="Refresh job details and report" onClick={refresh}
                  disabled={!job?.jobId || isLoading || report.isFetching}
                  sx={{ color: 'text.secondary', '&:hover': { bgcolor: S.cardHover } }}>
                  <RefreshRounded />
                </IconButton>
              </span>
            </Tooltip>
            <Tooltip title={report.error ? 'Report unavailable. Refresh to retry.' : 'Download HTML report'}>
              <span>
                <IconButton aria-label="Download HTML report" onClick={downloadReport}
                  disabled={!report.data || report.isFetching}
                  sx={{ color: 'text.secondary', '&:hover': { bgcolor: S.cardHover } }}>
                  <DownloadRounded />
                </IconButton>
              </span>
            </Tooltip>
            <Tooltip title="Close">
              <IconButton aria-label="Close job details" onClick={onClose}
                sx={{ color: 'text.secondary', '&:hover': { bgcolor: S.cardHover } }}>
                <CloseRounded />
              </IconButton>
            </Tooltip>
          </Stack>
        </Stack>
      </DialogTitle>
      <Tabs value={tab} onChange={(_, value) => setTab(value)} aria-label="Job details sections"
        sx={{ flexShrink: 0, '& .MuiTab-root.Mui-selected': { color: 'text.primary' } }}>
        <Tab id="job-overview-tab" aria-controls="job-overview-panel" value="overview" icon={<InfoOutlined />} iconPosition="start" label="Overview" />
        <Tab id="job-logs-tab" aria-controls="job-logs-panel" value="logs" icon={<ArticleOutlined />} iconPosition="start" label="Logs" />
      </Tabs>
      {tab === 'logs' ? (
        <Box role="tabpanel" id="job-logs-panel" aria-labelledby="job-logs-tab" sx={{ flex: 1, minHeight: 0 }}>
          <LogViewerDrawer jobId={job?.jobId} open={open} embedded />
        </Box>
      ) : <DialogContent role="tabpanel" id="job-overview-panel" aria-labelledby="job-overview-tab" sx={{ p: { xs: 1.25, sm: 2 }, bgcolor: S.card }}>
        {error && <Alert severity="error" action={<Button color="inherit" onClick={() => refetch()}>Retry</Button>}>
          {error?.response?.data?.message || error.message || 'Failed to load job details'}
        </Alert>}
        {isLoading && !data ? (
          <Stack alignItems="center" py={6} spacing={1.5}><CircularProgress aria-label="Loading job details" size={28} /><Typography variant="caption">Loading job details</Typography></Stack>
        ) : (
          <Stack spacing={1.25}>
            <Stack direction="row" spacing={0.75} flexWrap="wrap" useFlexGap>
              <Chip size="small" color={paused ? 'warning' : ['SUCCESS', 'COMPLETED'].includes(live.status)
                ? 'success' : live.status === 'FAILED' ? 'error' : 'default'}
                label={paused ? 'Paused' : ['SUCCESS', 'COMPLETED'].includes(live.status) ? 'Completed' : live.status} />
              <Chip size="small" variant="outlined" label={live.step || 'Waiting'} />
              {data?.queuePosition != null && <Chip size="small" variant="outlined" label={data.queuePosition === 0 ? 'Downloading slot' : `Queue position ${data.queuePosition}`} />}
              {live.recordId && <Chip size="small" variant="outlined" label={`${live.recordName || 'Record'} #${live.recordId}`} />}
            </Stack>

            <Box sx={{ borderRadius: 2.5, border: `1px solid ${S.border}`, p: 1.25, bgcolor: S.inset }}>
              <Stack direction="row" justifyContent="space-between" alignItems="baseline" mb={0.75}>
                <Typography variant="caption" fontWeight={750}>{paused ? 'Progress retained' : 'Overall progress'}</Typography>
                <Typography variant="body2" fontWeight={850} sx={{ fontVariantNumeric: 'tabular-nums' }}>{percent.toFixed(1)}%</Typography>
              </Stack>
              <LinearProgress aria-label="Overall job progress" value={percent} variant="determinate" color={paused ? 'warning' : 'primary'} sx={{ height: 7, borderRadius: 999 }} />
              <Stack direction="row" spacing={1} flexWrap="wrap" mt={0.9} useFlexGap>
                {isDownloading && <Chip size="small" icon={<SpeedRounded />} label={paused ? 'Speed paused' : formatSpeed(transfer.speed) || 'Speed unavailable'} />}
                {isDownloading && <Chip size="small" icon={<HourglassBottomRounded />} label={paused ? 'ETA paused' : `ETA ${formatEta(transfer.eta) || 'unavailable'}`} />}
                <Chip size="small" label={`Transferred ${formatBytes(transfer.downloaded, 'Unknown')} / ${formatSize(transfer.total, 'Unknown')}`} />
                {terminal && <Chip size="small" label={['SUCCESS', 'COMPLETED'].includes(live.status) ? 'Transfer finished' : 'Transfer stopped'} />}
              </Stack>
            </Box>

            {live.failReason && <Alert severity="error">{live.failReason}</Alert>}
            <Box sx={{ display: 'grid', gridTemplateColumns: { xs: '1fr', md: 'repeat(2, minmax(0, 1fr))' }, gap: 1.25 }}>
              <DetailCard icon={MovieRounded} title="Source and mapping" T={T} S={S}>
                <Fact label="File">{live.fileName || params.fileName || (terminal ? 'Unavailable' : 'Awaiting source filename')}</Fact>
                <Fact label="Source">{live.sourceType || 'Unknown'}</Fact>
                <Fact label="Host / origin">{sourceName}</Fact>
                <Fact label="Record">{params.record?.name || live.recordName || params.recordId}</Fact>
                <Fact label="Season / episode">{params.season != null ? `S${params.season} E${params.episode ?? 'Not specified'}` : 'Not applicable'}</Fact>
                <Fact label="Destination">{params.folderName || 'Default library folder'}</Fact>
                <Fact label="Server path">{params.localFilePath || (live.sourceType === 'LOCAL' ? 'Unavailable' : 'Not applicable (remote source)')}</Fact>
                <Fact label="Expected size">{formatSize(params.expectedSize, 'Not specified')}</Fact>
              </DetailCard>

              <DetailCard icon={SettingsRounded} title="Configuration" T={T} S={S}>
                <Fact label="Quality">{isYoutube ? params.videoQuality || params.videoITag || 'Best available' : 'Original source quality'}</Fact>
                <Fact label="Audio">{isYoutube ? params.audioITag || (params.onlyAudio ? 'Audio only' : 'Default selection') : 'Original source audio'}</Fact>
                <Fact label="Extract archive">{valueLabel(params.extract)}</Fact>
                <Fact label="Custom rename">{valueLabel(params.rename)}</Fact>
                <Fact label="Authenticated">{valueLabel(data?.persisted && data.persisted.urlProtected == null && terminal ? null : params.urlProtected)}</Fact>
                <Fact label="Duplicate override">{valueLabel(params.allowDuplicate)}</Fact>
                <Fact label="Track review">{valueLabel(params.reviewTracks)}</Fact>
                <Fact label="Playlist items">{params.playlistItemCount || 'Single item'}</Fact>
              </DetailCard>

              <DetailCard icon={HourglassBottomRounded} title="Timing" T={T} S={S}>
                <Fact label="Active elapsed">{formatDurationMs(live.elapsedMs)}</Fact>
                <Fact label="Wall time">{formatDurationMs(live.wallTimeMs)}</Fact>
                <Fact label="Paused total">{formatDurationMs(live.pausedMs)}</Fact>
                <Fact label="Paused now">{paused ? formatDurationMs(live.pausedForMs) : 'No'}</Fact>
                <Fact label="Started">{live.startTime ? new Date(live.startTime).toLocaleString() : null}</Fact>
                <Fact label="Finished">{live.completedAt ? new Date(live.completedAt).toLocaleString() : terminal ? 'Unavailable' : 'In progress'}</Fact>
              </DetailCard>

              <DetailCard icon={LinkRounded} title="Identifiers" T={T} S={S}>
                <Fact label="Job ID">{live.jobId}</Fact>
                <Fact label="Aria2 GID">{data?.gid || (isYoutube || live.sourceType === 'LOCAL' ? 'Not applicable' : terminal ? 'Unavailable' : 'Awaiting assignment')}</Fact>
                <Fact label="Queue position">{data?.queuePosition ?? 'Not queued'}</Fact>
                <Fact label="Aria2 status">{data?.queue?.aria2Online ? 'Online' : 'Unavailable'}</Fact>
                <Divider sx={{ my: 0.75 }} />
                <Stack direction="row" spacing={0.75} flexWrap="wrap" useFlexGap>
                  <Button size="small" color="inherit" sx={{ '&:hover': { bgcolor: S.cardHover } }} startIcon={<ContentCopyRounded />}
                    disabled={!live.jobId} onClick={() => copy('Job ID', live.jobId)}>Copy job ID</Button>
                  {params.uri && <Button size="small" color="inherit" sx={{ '&:hover': { bgcolor: S.cardHover } }} startIcon={<ContentCopyRounded />}
                    onClick={() => copy('Source URL', params.uri)}>Copy source URL</Button>}
                </Stack>
              </DetailCard>
            </Box>

            {files.length > 0 && (
              <DetailCard icon={PlaylistPlayRounded} title={`Files (${files.length})`} T={T} S={S}>
                <Stack spacing={0.75}>
                  {files.map(file => (
                    <Box key={file.index} sx={{ borderRadius: 2, border: `1px solid ${S.border}`, p: 1 }}>
                      <Stack direction="row" spacing={0.75} alignItems="center" justifyContent="space-between">
                        <Typography variant="caption" fontWeight={750} sx={{ minWidth: 0, overflowWrap: 'anywhere' }}>
                          {file.index}. {files.length === 1 && file.status === 'done' && live.fileName ? live.fileName : file.name}
                        </Typography>
                        <Chip size="small" color={file.status === 'failed' ? 'error' : file.status === 'done' ? 'success' : 'default'} label={file.status} />
                      </Stack>
                      <Typography variant="caption" color="text.secondary" display="block" mt={0.4}>
                        {file.subStep || (file.status === 'done' ? 'Completed' : file.status === 'failed' ? 'Failed' : 'Pending')} · FFmpeg {Math.round(file.ffmpegPercent || 0)}% · MediaInfo {Math.round(file.mediaInfoPercent || 0)}%
                      </Typography>
                    </Box>
                  ))}
                </Stack>
              </DetailCard>
            )}
            {Array.isArray(data?.timeline) && data.timeline.length > 0 && (
              <DetailCard icon={HourglassBottomRounded} title="Job timeline" T={T} S={S}>
                <Stack spacing={0.75}>
                  {data.timeline.map((event, index) => (
                    <Stack key={`${event.timestamp}-${index}`} direction="row" spacing={1} alignItems="flex-start">
                      <Box sx={{ width: 8, height: 8, borderRadius: 999, mt: 0.6, flexShrink: 0,
                        bgcolor: event.level === 'ERROR' ? T.error : T.teal }} />
                      <Box minWidth={0} flex={1}>
                        <Stack direction="row" spacing={1} justifyContent="space-between">
                          <Typography variant="caption" fontWeight={750}>{event.step}</Typography>
                          <Typography variant="caption" color="text.secondary">{new Date(event.timestamp).toLocaleTimeString()}</Typography>
                        </Stack>
                        <Typography variant="caption" color="text.secondary" sx={{ wordBreak: 'break-word' }}>{event.message}</Typography>
                      </Box>
                    </Stack>
                  ))}
                </Stack>
              </DetailCard>
            )}
          </Stack>
        )}
      </DialogContent>}
    </SheetDialog>
  );
}
