import React, { useMemo } from 'react';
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
} from '@mui/icons-material';
import { useQuery } from '@tanstack/react-query';
import SheetDialog from '@shared/components/SheetDialog';
import { notify } from '@shared/notify';
import CommonServices from '@shared/services/CommonServices';
import { useT } from '@shared/theme';
import { adminSurface } from '@features/admin/adminUi';
import { formatBytes, formatDurationMs, formatEta, formatSpeed } from '../utils/format';
import { getJobDetails } from '../services/ingestionApi';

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
      <Typography variant="caption" fontWeight={650} sx={{ minWidth: 0, overflowWrap: 'anywhere' }}>{children ?? 'Not set'}</Typography>
    </Box>
  );
}

function valueLabel(value) {
  if (value == null || value === '') return 'Not set';
  return typeof value === 'boolean' ? (value ? 'Yes' : 'No') : value;
}

export default function JobInfoDialog({ job, open, onClose }) {
  const T = useT();
  const S = adminSurface(T);
  const { data, isLoading } = useQuery({
    queryKey: ['ingestion-job-details', job?.jobId],
    queryFn: () => getJobDetails(job.jobId),
    enabled: Boolean(open && job?.jobId),
    refetchInterval: open ? 5_000 : false,
  });

  const live = data?.live || job || {};
  const params = data?.params || {};
  const progress = live.progress || {};
  const percent = Math.min(100, Math.max(0, Number(live.overallPercent ?? progress.percent ?? 0)));
  const paused = live.status === 'PAUSED' || progress.phase === 'aria2-paused';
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
    <SheetDialog open={open} onClose={onClose} fullWidth maxWidth="md" PaperProps={{ sx: { bgcolor: S.card } }}>
      <DialogTitle sx={{ pr: 6, borderBottom: `1px solid ${S.divider}` }}>
        <Stack direction="row" spacing={1} alignItems="center">
          <InfoOutlined sx={{ color: T.teal }} />
          <Box minWidth={0}>
            <Typography fontWeight={850} noWrap>Job details</Typography>
            <Typography variant="caption" color="text.secondary" noWrap>{live.fileName || live.jobId}</Typography>
          </Box>
        </Stack>
        <IconButton aria-label="Close job details" onClick={onClose} sx={{ position: 'absolute', right: 10, top: 10 }}>
          <CloseRounded />
        </IconButton>
      </DialogTitle>
      <DialogContent sx={{ p: { xs: 1.25, sm: 2 }, bgcolor: S.card }}>
        {isLoading && !data ? (
          <Stack alignItems="center" py={6} spacing={1.5}><CircularProgress size={28} /><Typography variant="caption">Loading job details</Typography></Stack>
        ) : (
          <Stack spacing={1.25}>
            <Stack direction="row" spacing={0.75} flexWrap="wrap" useFlexGap>
              <Chip size="small" color={paused ? 'warning' : 'primary'} label={paused ? 'Paused' : live.status} />
              <Chip size="small" variant="outlined" label={live.step || 'Waiting'} />
              {data?.queuePosition != null && <Chip size="small" variant="outlined" label={data.queuePosition === 0 ? 'Downloading slot' : `Queue position ${data.queuePosition}`} />}
              {live.recordId && <Chip size="small" variant="outlined" label={`${live.recordName || 'Record'} #${live.recordId}`} />}
            </Stack>

            <Box sx={{ borderRadius: 2.5, border: `1px solid ${S.border}`, p: 1.25, bgcolor: S.inset }}>
              <Stack direction="row" justifyContent="space-between" alignItems="baseline" mb={0.75}>
                <Typography variant="caption" fontWeight={750}>{paused ? 'Progress retained' : 'Overall progress'}</Typography>
                <Typography variant="body2" fontWeight={850} sx={{ fontVariantNumeric: 'tabular-nums' }}>{percent.toFixed(1)}%</Typography>
              </Stack>
              <LinearProgress value={percent} variant="determinate" color={paused ? 'warning' : 'primary'} sx={{ height: 7, borderRadius: 999 }} />
              <Stack direction="row" spacing={1} flexWrap="wrap" mt={0.9} useFlexGap>
                <Chip size="small" icon={<SpeedRounded />} label={paused ? 'Speed paused' : valueLabel(formatSpeed(progress.speed))} />
                <Chip size="small" icon={<HourglassBottomRounded />} label={paused ? 'ETA paused' : `ETA ${valueLabel(formatEta(progress.eta))}`} />
                <Chip size="small" label={`${formatBytes(progress.downloaded)} / ${formatBytes(progress.total)}`} />
              </Stack>
            </Box>

            {live.failReason && <Alert severity="error">{live.failReason}</Alert>}
            <Box sx={{ display: 'grid', gridTemplateColumns: { xs: '1fr', md: 'repeat(2, minmax(0, 1fr))' }, gap: 1.25 }}>
              <DetailCard icon={MovieRounded} title="Source and mapping" T={T} S={S}>
                <Fact label="File">{live.fileName || params.fileName}</Fact>
                <Fact label="Source">{live.sourceType || 'Unknown'}</Fact>
                <Fact label="Host / origin">{sourceName}</Fact>
                <Fact label="Record">{params.record?.name || live.recordName || params.recordId}</Fact>
                <Fact label="Season / episode">{params.season != null ? `S${params.season} E${params.episode ?? 'Not set'}` : null}</Fact>
                <Fact label="Destination">{params.folderName || 'Default library folder'}</Fact>
                <Fact label="Server path">{params.localFilePath}</Fact>
                <Fact label="Expected size">{formatBytes(params.expectedSize)}</Fact>
              </DetailCard>

              <DetailCard icon={SettingsRounded} title="Configuration" T={T} S={S}>
                <Fact label="Quality">{params.videoQuality || params.videoITag}</Fact>
                <Fact label="Audio">{params.audioITag || (params.onlyAudio ? 'Audio only' : 'Default selection')}</Fact>
                <Fact label="Extract archive">{valueLabel(params.extract)}</Fact>
                <Fact label="Custom rename">{valueLabel(params.rename)}</Fact>
                <Fact label="Authenticated">{valueLabel(params.urlProtected)}</Fact>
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
              </DetailCard>

              <DetailCard icon={LinkRounded} title="Identifiers" T={T} S={S}>
                <Fact label="Job ID">{live.jobId}</Fact>
                <Fact label="Aria2 GID">{data?.gid}</Fact>
                <Fact label="Queue position">{data?.queuePosition ?? 'Not queued'}</Fact>
                <Fact label="Aria2 status">{data?.queue?.aria2Online ? 'Online' : 'Unavailable'}</Fact>
                <Divider sx={{ my: 0.75 }} />
                <Stack direction="row" spacing={0.75} flexWrap="wrap" useFlexGap>
                  <Chip clickable size="small" icon={<ContentCopyRounded />} label="Copy job ID" onClick={() => copy('Job ID', live.jobId)} />
                  {params.uri && <Chip clickable size="small" icon={<ContentCopyRounded />} label="Copy source URL" onClick={() => copy('Source URL', params.uri)} />}
                </Stack>
              </DetailCard>
            </Box>

            {files.length > 0 && (
              <DetailCard icon={PlaylistPlayRounded} title={`Files (${files.length})`} T={T} S={S}>
                <Stack spacing={0.75}>
                  {files.map(file => (
                    <Box key={file.index} sx={{ borderRadius: 2, border: `1px solid ${S.border}`, p: 1 }}>
                      <Stack direction="row" spacing={0.75} alignItems="center" justifyContent="space-between">
                        <Typography variant="caption" fontWeight={750} sx={{ minWidth: 0, overflowWrap: 'anywhere' }}>{file.index}. {file.name}</Typography>
                        <Chip size="small" color={file.status === 'failed' ? 'error' : file.status === 'done' ? 'success' : 'default'} label={file.status} />
                      </Stack>
                      <Typography variant="caption" color="text.secondary" display="block" mt={0.4}>
                        {file.subStep || 'Pending'} · FFmpeg {Math.round(file.ffmpegPercent || 0)}% · MediaInfo {Math.round(file.mediaInfoPercent || 0)}%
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
      </DialogContent>
    </SheetDialog>
  );
}
