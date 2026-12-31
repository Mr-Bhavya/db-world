import React, { memo, useCallback, useMemo, useState } from 'react';
import {
  alpha,
  Button,
  CircularProgress,
  IconButton,
  Stack,
  Tooltip,
  useTheme,
} from '@mui/material';
import {
  Cancel,
  Delete,
  Edit,
  FastForward,
  Pause,
  PlayArrow,
  Replay,
} from '@mui/icons-material';
import { notify } from '@shared/notify';
import { useQueryClient } from '@tanstack/react-query';
import useIngestionStore from '../store/ingestionStore';
import {
  pauseJob,
  resumeJob,
  cancelJob,
  releaseJob,
  deleteJob,
  getJobStatus,
} from '../services/ingestionApi';
import RerunEditDialog from './RerunEditDialog';
import LiveEditDialog from './LiveEditDialog';
import ConfirmDialog from '@features/admin/filemanager/components/ConfirmDialog';

const TERMINAL = ['SUCCESS', 'FAILED', 'CANCELLED'];

function DesktopActionButton({
  title,
  colorKey,
  icon,
  onClick,
  disabled,
  loading,
  subtle = false,
}) {
  const theme = useTheme();

  const paletteColor = useMemo(() => {
    switch (colorKey) {
      case 'success':
        return theme.palette.success.main;
      case 'error':
        return theme.palette.error.main;
      case 'warning':
        return theme.palette.warning.main;
      case 'primary':
        return theme.palette.primary.main;
      default:
        return theme.palette.text.secondary;
    }
  }, [colorKey, theme]);

  return (
    <Tooltip title={title}>
      <span>
        <IconButton
          size="small"
          onClick={onClick}
          disabled={disabled}
          aria-label={title}
          sx={{
            width: 30,
            height: 30,
            borderRadius: 2,
            color: paletteColor,
            border: `1px solid ${alpha(paletteColor, subtle ? 0.14 : 0.22)}`,
            bgcolor: alpha(paletteColor, subtle ? 0.04 : 0.08),
            transition: 'all 0.18s ease',
            '&:hover': {
              bgcolor: alpha(paletteColor, 0.14),
              borderColor: alpha(paletteColor, 0.3),
            },
            '&.Mui-disabled': {
              opacity: 0.55,
            },
          }}
        >
          {loading ? <CircularProgress size={14} color="inherit" /> : icon}
        </IconButton>
      </span>
    </Tooltip>
  );
}

function MobileActionButton({
  label,
  colorKey,
  icon,
  onClick,
  disabled,
  loading,
  subtle = false,
  compact = false,
}) {
  const theme = useTheme();

  const paletteColor = useMemo(() => {
    switch (colorKey) {
      case 'success':
        return theme.palette.success.main;
      case 'error':
        return theme.palette.error.main;
      case 'warning':
        return theme.palette.warning.main;
      case 'primary':
        return theme.palette.primary.main;
      default:
        return theme.palette.text.secondary;
    }
  }, [colorKey, theme]);

  if (compact) {
    return (
      <Tooltip title={label}>
        <span>
          <IconButton
            size="small"
            onClick={onClick}
            disabled={disabled}
            aria-label={label}
            sx={{
              width: 40,
              height: 40,
              borderRadius: 2,
              color: paletteColor,
              border: `1px solid ${alpha(paletteColor, subtle ? 0.14 : 0.22)}`,
              bgcolor: alpha(paletteColor, subtle ? 0.04 : 0.08),
              '&:hover': {
                bgcolor: alpha(paletteColor, 0.12),
              },
            }}
          >
            {loading ? <CircularProgress size={13} color="inherit" /> : icon}
          </IconButton>
        </span>
      </Tooltip>
    );
  }

  return (
    <Button
      size="small"
      variant="text"
      startIcon={loading ? <CircularProgress size={12} color="inherit" /> : icon}
      onClick={onClick}
      disabled={disabled}
      sx={{
        minWidth: 0,
        minHeight: 36,
        px: 0.9,
        py: 0.35,
        borderRadius: 999,
        color: paletteColor,
        fontSize: '0.7rem',
        fontWeight: 700,
        textTransform: 'none',
        bgcolor: subtle ? 'transparent' : alpha(paletteColor, 0.06),
        '&:hover': {
          bgcolor: alpha(paletteColor, 0.1),
        },
      }}
    >
      {label}
    </Button>
  );
}

function JobActionsComponent({ job, layout = 'desktop', compactMobile = false }) {
  const qc = useQueryClient();
  const setJobs = useIngestionStore((s) => s.setJobs);
  const [busy, setBusy] = useState(null);
  const [rerunEditOpen, setRerunEditOpen] = useState(false);
  const [liveEditOpen, setLiveEditOpen] = useState(false);
  const [pendingConfirm, setPendingConfirm] = useState(null);

  const status = job.status;
  const sourceType = job.sourceType;

  const isYt = sourceType === 'YOUTUBE' || sourceType === 'LOCAL';
  const isTerminal = TERMINAL.includes(status);
  const isPaused = status === 'PAUSED';
  const canPause = !isTerminal && status === 'DOWNLOADING' && !isYt;
  // Live-edit is only useful before processing consumes the request (Queued / Started /
  // Downloading / Paused). Once processing or terminal, use "Edit & rerun" instead.
  const canLiveEdit = !isTerminal && status !== 'PROCESSING';

  const invalidateHistory = useCallback(() => {
    qc.invalidateQueries({ queryKey: ['ingestion-history'] });
  }, [qc]);

  const refreshLiveStatus = useCallback(async () => {
    try {
      const response = await getJobStatus();
      setJobs(response?.data ?? response ?? {});
    } catch {
      // The WebSocket remains the fallback transport.
    }
  }, [setJobs]);

  const act = useCallback(
    async (name, fn) => {
      setBusy(name);
      try {
        const res = await fn();

        if (res?.httpStatusCode >= 400) {
          notify.warning(res?.message || `${name} failed`);
        } else {
          notify.success(res?.message || `${name} completed`);
          invalidateHistory();
        }
      } catch (e) {
        notify.error(e?.response?.data?.message ?? `${name} failed`);
      } finally {
        setBusy(null);
        await refreshLiveStatus();
      }
    },
    [invalidateHistory, refreshLiveStatus]
  );

  const actions = useMemo(() => {
    const list = [];

    // "Run now": pull a still-queued job out of the download queue to download in parallel.
    if (status === 'QUEUED') {
      list.push({
        key: 'RunNow',
        label: 'Run now',
        colorKey: 'success',
        icon: <FastForward fontSize="small" />,
        onClick: () => act('RunNow', () => releaseJob(job.jobId)),
      });
    }

    if (canPause) {
      list.push({
        key: 'Pause',
        label: 'Pause',
        colorKey: 'warning',
        icon: <Pause fontSize="small" />,
        onClick: () => act('Pause', () => pauseJob(job.jobId)),
      });
    }

    if (isPaused) {
      list.push({
        key: 'Resume',
        label: 'Resume',
        colorKey: 'success',
        icon: <PlayArrow fontSize="small" />,
        onClick: () => act('Resume', () => resumeJob(job.jobId)),
      });
    }

    if (canLiveEdit) {
      list.push({
        key: 'Edit',
        label: 'Edit job',
        colorKey: 'primary',
        icon: <Edit fontSize="small" />,
        onClick: () => setLiveEditOpen(true),
        subtle: true,
      });
    }

    if (!isTerminal) {
      list.push({
        key: 'Cancel',
        label: 'Cancel',
        colorKey: 'error',
        icon: <Cancel fontSize="small" />,
        onClick: () => setPendingConfirm({
          title: 'Cancel job?',
          message: 'The download stops and any partially downloaded files are discarded.',
          confirmLabel: 'Cancel job',
          run: () => act('Cancel', () => cancelJob(job.jobId)),
        }),
      });
    }

    if (isTerminal) {
      // One "Rerun" that opens the prefilled dialog — submit unchanged to rerun as-is, or edit
      // first. (The old dedicated plain-Rerun button was redundant with this.)
      list.push({
        key: 'Rerun',
        label: 'Rerun',
        colorKey: 'primary',
        icon: <Replay fontSize="small" />,
        onClick: () => setRerunEditOpen(true),
      });
    }

    list.push({
      key: 'Delete',
      label: 'Delete',
      colorKey: 'error',
      icon: <Delete fontSize="small" />,
      onClick: () => setPendingConfirm({
        title: isTerminal ? 'Delete job?' : 'Stop and delete job?',
        message: isTerminal
          ? 'The job and its logs are removed from history. Imported media files are not touched.'
          : 'The running job is cancelled, partial files are discarded and the job is removed from history.',
        confirmLabel: 'Delete',
        run: () => act('Delete', () => deleteJob(job.jobId)),
      }),
      subtle: true,
    });

    return list;
  }, [canPause, isPaused, isTerminal, canLiveEdit, status, act, job.jobId]);

  const closeRerunEdit = useCallback(() => {
    setRerunEditOpen(false);
    invalidateHistory();
  }, [invalidateHistory]);

  const rerunEditDialog = rerunEditOpen ? (
    <RerunEditDialog jobId={job.jobId} open={rerunEditOpen} onClose={closeRerunEdit} />
  ) : null;

  const liveEditDialog = liveEditOpen ? (
    <LiveEditDialog
      jobId={job.jobId}
      status={status}
      open={liveEditOpen}
      onClose={() => setLiveEditOpen(false)}
    />
  ) : null;

  const confirmDialog = (
    <ConfirmDialog
      open={!!pendingConfirm}
      title={pendingConfirm?.title}
      message={pendingConfirm?.message}
      confirmLabel={pendingConfirm?.confirmLabel}
      onConfirm={() => {
        const run = pendingConfirm?.run;
        setPendingConfirm(null);
        run?.();
      }}
      onClose={() => setPendingConfirm(null)}
    />
  );

  if (layout === 'mobile') {
    return (
      <Stack direction="row" spacing={0.4} alignItems="center" flexShrink={0}>
        {actions.map((action) => (
          <MobileActionButton
            key={action.key}
            label={action.label}
            colorKey={action.colorKey}
            icon={action.icon}
            onClick={action.onClick}
            disabled={!!busy}
            loading={busy === action.key}
            subtle={action.subtle}
            compact={compactMobile}
          />
        ))}
        {rerunEditDialog}
        {liveEditDialog}
        {confirmDialog}
      </Stack>
    );
  }

  return (
    <Stack direction="row" spacing={0.35} alignItems="center">
      {actions.map((action) => (
        <DesktopActionButton
          key={action.key}
          title={action.label}
          colorKey={action.colorKey}
          icon={action.icon}
          onClick={action.onClick}
          disabled={!!busy}
          loading={busy === action.key}
          subtle={action.subtle}
        />
      ))}
      {rerunEditDialog}
      {liveEditDialog}
      {confirmDialog}
    </Stack>
  );
}

const JobActions = memo(JobActionsComponent);
export default JobActions;