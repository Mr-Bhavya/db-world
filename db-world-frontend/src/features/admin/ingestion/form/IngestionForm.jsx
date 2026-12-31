import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { notify } from '@shared/notify';
import {
  Alert,
  Box,
  Button,
  Chip,
  CircularProgress,
  Divider,
  FormControlLabel,
  InputAdornment,
  MenuItem,
  Paper,
  Stack,
  Switch,
  TextField,
  ToggleButton,
  ToggleButtonGroup,
  Typography,
  useMediaQuery,
  useTheme,
} from '@mui/material';
import { zodResolver } from '@hookform/resolvers/zod';
import { Controller, useFieldArray, useForm, useWatch } from 'react-hook-form';
import {
  AddRounded as Add,
  ArchiveRounded as Archive,
  ClearRounded as Clear,
  CloseRounded as Close,
  LinkRounded as LinkIcon,
  LockRounded as Lock,
  LockOutlined,
  PlaylistPlayRounded as PlaylistPlay,
  SendRounded as Send,
  TvRounded as Tv,
  UploadFileRounded as UploadFile,
  VideoSettingsRounded as VideoSettings,
  QueueMusicRounded as QueueMusic,
  AutoAwesomeRounded as AutoAwesome,
  LockResetRounded as LockReset,
  SubtitlesRounded as Subtitles,
  InsertDriveFileRounded as InsertDriveFile,
  CloudUploadRounded as CloudUpload,
} from '@mui/icons-material';
import { AnimatePresence } from 'framer-motion';
import { useQuery } from '@tanstack/react-query';
import { useT } from '@shared/theme';
import { adminSurface } from '@features/admin/adminUi';
import RecordSearch from './RecordSearch';
import YtFormatPicker from './YtFormatPicker';
import PlaylistPicker from './PlaylistPicker';
import { detectUrlType, isYtDlp } from './UrlDetector';
import { EpisodePicker, SeasonPicker, useTmdbSeasons } from './EpisodePickers';
import { getIngestionUploadLocations, linkExistingFile, listServerMediaNames, resolveServerPath, resolveUploadedFilePath, startIngestion } from '../services/ingestionApi';
import { getMediaFiles } from '../../api/adminApi';
import { useYtFormats } from '../hooks/useYtFormats';
import useIngestionStore from '../store/ingestionStore';
import { OptionTile, SectionCard } from './IngestionFormParts';
import { UrlRow } from './UrlRow';
import { EMPTY_DEFAULTS, schema } from './ingestionSchema';
import { mediaDuplicateKey, sourceFileName } from './mediaDuplicate';
import { formatSize } from '../utils/format';
import FileBrowserDialog from '../files/FileBrowserDialog';
import { useUploadManager } from '@features/admin/filemanager/upload/useUploadManager';

// ─────────────────────────────────────────────────────────────────────────────
// Main Form
// ─────────────────────────────────────────────────────────────────────────────

export default function IngestionForm({
  onSubmitted,
  initialValues = null,
  dialogMode = false,
  onCancel,
  submitOverride = null,
}) {
  const theme = useTheme();
  const T = useT();
  const S = adminSurface(T);
  const isLgUp = useMediaQuery(theme.breakpoints.up('lg'));
  const isSmDown = useMediaQuery(theme.breakpoints.down('sm'));
  const setActiveTab = useIngestionStore((s) => s.setActiveTab);
  const uploadManager = useUploadManager();
  const { data: fileLocations = [] } = useQuery({
    queryKey: ['ingestion', 'upload-locations'],
    queryFn: getIngestionUploadLocations,
    staleTime: 60_000,
  });

  const torrentInputRef = useRef(null);
  const fetchTimerRef = useRef(null);

  const [torrentFile, setTorrentFile] = useState(null);
  const [torrentBase64, setTorrentBase64] = useState(null);
  const [playlistSelected, setPlaylistSelected] = useState(new Set());
  const [fetchUrl, setFetchUrl] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [showZipPassword, setShowZipPassword] = useState(false);
  const [sourceMode, setSourceMode] = useState('url');
  const [serverPath, setServerPath] = useState('');
  const [serverFileNames, setServerFileNames] = useState([]);
  const [serverBrowserOpen, setServerBrowserOpen] = useState(false);
  const [deviceFiles, setDeviceFiles] = useState([]);
  const [sourceDuplicateOverride, setSourceDuplicateOverride] = useState(false);
  const [uploadLocationId, setUploadLocationId] = useState('');
  const deviceInputRef = useRef(null);
  const [duplicateOverrides, setDuplicateOverrides] = useState(() => new Set());

  // In dialog / rerun-with-edit mode the caller passes a form-shaped snapshot;
  // otherwise start from the empty defaults.
  const defaults = useMemo(
    () => (initialValues ? { ...EMPTY_DEFAULTS, ...initialValues } : EMPTY_DEFAULTS),
    [initialValues]
  );

  const {
    control,
    handleSubmit,
    setValue,
    reset,
    getValues,
    formState: { isSubmitting },
  } = useForm({
    resolver: zodResolver(schema),
    defaultValues: defaults,
    mode: 'onSubmit',
    reValidateMode: 'onChange',
  });

  const { fields, append, remove } = useFieldArray({
    control,
    name: 'urls',
  });

  const watchedUrls = useWatch({ control, name: 'urls' });
  const urls = useMemo(() => watchedUrls || [], [watchedUrls]);
  const audioOnly = !!useWatch({ control, name: 'audioOnly' });
  const videoITag = useWatch({ control, name: 'videoITag' });
  const audioITag = useWatch({ control, name: 'audioITag' });
  const record = useWatch({ control, name: 'record' });
  const season = useWatch({ control, name: 'season' });
  const episode = useWatch({ control, name: 'episode' });

  const { data: existingMediaFiles = [] } = useQuery({
    queryKey: ['ingestion', 'media-files', record?.id],
    queryFn: () => getMediaFiles(record.id),
    enabled: !!record?.id,
    staleTime: 30_000,
  });

  const firstUrl = useMemo(() => (urls?.[0]?.url || '').trim(), [urls]);
  const firstType = useMemo(() => detectUrlType(firstUrl), [firstUrl]);
  const isYtMode = useMemo(() => isYtDlp(firstType), [firstType]);
  const isTvRecord = useMemo(() => record?.type === 'TV_SERIES', [record]);

  const showPerUrlEpisode = useMemo(
    () => isTvRecord && fields.length > 1,
    [isTvRecord, fields.length]
  );

  // TMDB seasons/episodes for the season + episode pickers. Empty for movies,
  // for an unpicked record, or when the fetch fails — the pickers stay usable
  // as plain numeric fields in all three cases.
  const tmdbSeasons = useTmdbSeasons(isTvRecord ? record : null);

  const nonEmptyUrlsCount = useMemo(
    () => urls.filter((u) => (u?.url || '').trim()).length,
    [urls]
  );

  const duplicateWarnings = useMemo(() => urls.map((entry, index) => {
    const url = (entry?.url || '').trim();
    if (!url) return null;
    const candidateName = entry?.rename && entry?.customName
      ? entry.customName.trim()
      : sourceFileName(url);
    const candidateKey = mediaDuplicateKey(candidateName);
    const exactRow = urls.findIndex((other, otherIndex) => (
      otherIndex !== index && (other?.url || '').trim() === url
    ));
    if (exactRow >= 0) {
      return {
        kind: 'url',
        message: `This URL already appears in row ${exactRow + 1}.`,
        fileName: sourceFileName(url),
      };
    }
    const match = candidateKey ? existingMediaFiles.find((file) => {
      const currentKey = mediaDuplicateKey(file.fileName);
      const originalKey = mediaDuplicateKey(file.technicalInfo?.originalFileName);
      return currentKey === candidateKey || originalKey === candidateKey;
    }) : null;
    return match ? {
      kind: 'file',
      message: 'A matching media version is already linked to this record.',
      fileName: match.fileName,
    } : null;
  }), [existingMediaFiles, urls]);

  const sourceDuplicateMatches = useMemo(() => {
    const candidates = sourceMode === 'server'
      ? (serverFileNames.length ? serverFileNames : (serverPath ? [sourceFileName(serverPath)] : []))
      : sourceMode === 'device'
        ? deviceFiles.map(file => file.name)
        : [];
    return candidates.flatMap(candidate => {
      const key = mediaDuplicateKey(candidate);
      const match = existingMediaFiles.find(file => (
        mediaDuplicateKey(file.fileName) === key
        || mediaDuplicateKey(file.technicalInfo?.originalFileName) === key
      ));
      return match ? [{ candidate, match }] : [];
    });
  }, [deviceFiles, existingMediaFiles, serverPath, serverFileNames, sourceMode]);

  useEffect(() => {
    if (uploadLocationId || !fileLocations.length) return;
    const preferred = fileLocations.find(location => (
      location.enabled && location.available && /temp|upload/i.test(`${location.label} ${location.absolutePath}`)
    )) || fileLocations.find(location => location.enabled && location.available);
    if (preferred) setUploadLocationId(preferred.id);
  }, [fileLocations, uploadLocationId]);

  useEffect(() => {
    setSourceDuplicateOverride(false);
  }, [sourceMode, serverPath, serverFileNames.length, deviceFiles.length]);

  // Pre-select the record when we arrived here from a record's "Add media files" button. Consumed
  // once (cleared after), and only for the main New Job form — never the rerun/edit dialog.
  const prefillRecord = useIngestionStore((s) => s.prefillRecord);
  const clearPrefillRecord = useIngestionStore((s) => s.clearPrefillRecord);
  useEffect(() => {
    if (dialogMode || initialValues || !prefillRecord) return;
    setValue('record', prefillRecord, { shouldDirty: true });
    clearPrefillRecord();
  }, [prefillRecord, dialogMode, initialValues, setValue, clearPrefillRecord]);

  useEffect(() => {
    if (fetchTimerRef.current) clearTimeout(fetchTimerRef.current);

    if (isYtMode && firstUrl) {
      fetchTimerRef.current = setTimeout(() => {
        setFetchUrl(firstUrl);
      }, 900);
    } else {
      setFetchUrl('');
    }

    return () => {
      if (fetchTimerRef.current) clearTimeout(fetchTimerRef.current);
    };
  }, [firstUrl, isYtMode]);

  const {
    data: formatsData,
    isFetching: formatsLoading,
    error: formatsError,
  } = useYtFormats(fetchUrl);

  const isPlaylist = useMemo(
    () => isYtMode && !!formatsData?.isPlaylist,
    [isYtMode, formatsData]
  );

  useEffect(() => {
    if (formatsData?.isPlaylist && formatsData?.playlistEntries?.length) {
      setPlaylistSelected(new Set(formatsData.playlistEntries.map((e) => e.index)));
    } else {
      setPlaylistSelected(new Set());
    }
  }, [formatsData]);

  useEffect(() => {
    if (!isYtMode) {
      setValue('videoITag', null);
      setValue('audioITag', null);
      setValue('audioOnly', false);
    }
  }, [isYtMode, setValue]);

  const clearTransientState = useCallback(() => {
    setFetchUrl('');
    setPlaylistSelected(new Set());
    setTorrentFile(null);
    setTorrentBase64(null);
  }, []);

  const handleReset = useCallback(() => {
    reset(defaults);
    clearTransientState();
    setDuplicateOverrides(new Set());
    setDeviceFiles([]);
    setServerPath('');
    setServerFileNames([]);
    setSourceMode('url');
    setSourceDuplicateOverride(false);
  }, [reset, clearTransientState, defaults]);

  const handleTorrentFile = useCallback((e) => {
    const file = e.target.files?.[0];
    if (!file) return;

    setTorrentFile(file);

    const reader = new FileReader();
    reader.onload = () => {
      const result = reader.result;
      if (typeof result === 'string') {
        const base64 = result.split(',')[1];
        setTorrentBase64(base64 || null);
      }
    };
    reader.readAsDataURL(file);
    e.target.value = '';
  }, []);

  const handleRemoveTorrent = useCallback(() => {
    setTorrentFile(null);
    setTorrentBase64(null);
  }, []);

  const handleAppendUrl = useCallback(() => {
    const currentUrls = getValues('urls') || [];
    const lastEpisodeValue = currentUrls.length
      ? Number(currentUrls[currentUrls.length - 1]?.episode) || null
      : null;

    append({
      url: '',
      customName: '',
      rename: false,
      episode: lastEpisodeValue != null ? lastEpisodeValue + 1 : null,
    });
  }, [append, getValues]);

  const queueJobsSequentially = useCallback(async (jobs) => {
    let ok = 0;
    let bad = 0;

    for (const job of jobs) {
      try {
        await startIngestion(job);
        ok += 1;
      } catch {
        bad += 1;
      }
    }

    return { ok, bad };
  }, []);

  const onSubmit = useCallback(
    async (data) => {
      const validUrls = (data.urls || [])
        .map((u, originalIndex) => ({
          ...u,
          url: (u.url || '').trim(),
          customName: (u.customName || '').trim(),
          originalIndex,
        }))
        .filter((u) => u.url);

      const uris = validUrls.map((u) => u.url);
      const blockedDuplicate = validUrls.some((entry) => {
        const originalIndex = entry.originalIndex;
        return duplicateWarnings[originalIndex] && !duplicateOverrides.has(originalIndex);
      });
      if (blockedDuplicate) {
        notify.warning('Review duplicate warnings or choose Add anyway before submitting');
        return;
      }
      if (sourceMode !== 'url' && sourceDuplicateMatches.length > 0 && !sourceDuplicateOverride) {
        notify.warning('Review the matching media warning or choose Add anyway');
        return;
      }

      if (!submitOverride && sourceMode === 'server' && !serverPath) {
        notify.warning('Select a server file or folder');
        return;
      }
      if (!submitOverride && sourceMode === 'device' && deviceFiles.length === 0) {
        notify.warning('Select at least one file to upload');
        return;
      }

      // A rerun (submitOverride) may proceed with no URL here — the server backfills the original
      // source (URL / .torrent bytes) that the params snapshot can't echo.
      if (!submitOverride && sourceMode === 'url' && !torrentBase64 && uris.length === 0) {
        notify.warning('Provide at least one URL or upload a .torrent file');
        return;
      }

      const sharedOptions = {
        recordId: data.record?.id ?? null,
        allowDuplicate: sourceMode === 'url'
          ? (validUrls.some(entry => duplicateOverrides.has(entry.originalIndex)) ? true : undefined)
          : sourceDuplicateOverride,
        onlyAudio: isYtMode ? !!data.audioOnly : false,
        extract: !!data.extract,
        urlProtected: !!data.useAuth,
        username: data.useAuth ? data.username : undefined,
        password: data.useAuth ? data.password : undefined,
        extractPassword:
          data.extract && data.zipPwd ? data.zipPwd : undefined,
        // Opt-in: pause after download to hand-pick audio/subtitle tracks on the live job.
        reviewTracks: data.reviewTracks,
        videoITag: isYtMode && !data.audioOnly ? data.videoITag : undefined,
        audioITag: isYtMode ? data.audioITag : undefined,
        // Quality preset — used by playlists (itags differ per video) and ignored by the
        // backend whenever a specific videoITag is present.
        videoQuality: isYtMode && !data.audioOnly ? (data.videoQuality || undefined) : undefined,
        ...(torrentBase64 ? { torrentBase64 } : {}),
      };

      if (sourceMode === 'server' && !submitOverride) {
        try {
          const res = await linkExistingFile({
            ...sharedOptions,
            localFilePath: serverPath,
            season: data.season != null ? Number(data.season) : null,
            episode: data.episode != null ? Number(data.episode) : null,
          });
          if (res?.httpStatusCode === 200 || res?.httpStatusCode === 201) {
            notify.success('Processing job started');
            handleReset();
            setActiveTab(1);
            onSubmitted?.();
          } else {
            notify.error(res?.message || 'Failed to start processing job');
          }
        } catch (error) {
          notify.error(error?.response?.data?.message ?? 'Failed to start processing job');
        }
        return;
      }

      if (sourceMode === 'device' && !submitOverride) {
        const location = fileLocations.find(item => item.id === uploadLocationId);
        if (!location) {
          notify.error('Select an upload destination');
          return;
        }
        uploadManager.startUploads(deviceFiles, {
          locationId: uploadLocationId,
          path: '/',
          onConflict: 'rename',
          onDone: (fileItem) => {
            void resolveUploadedFilePath(uploadLocationId, fileItem?.path || '/')
              .then(localFilePath => linkExistingFile({
                ...sharedOptions,
                localFilePath,
                season: data.season != null ? Number(data.season) : null,
                episode: data.episode != null ? Number(data.episode) : null,
              }))
              .then((result) => {
              if (result?.httpStatusCode >= 400 || result?.success === false) {
                throw new Error(result?.message || `Failed to process ${fileItem?.name || 'uploaded file'}`);
              }
              notify.success(`${fileItem?.name || 'File'} processing started`);
              setActiveTab(1);
              onSubmitted?.();
            }).catch(error => {
              notify.error(error?.response?.data?.message ?? error?.message ?? `Failed to process ${fileItem?.name || 'uploaded file'}`);
            });
          },
        });
        notify.success(`${deviceFiles.length} upload${deviceFiles.length > 1 ? 's' : ''} started in the background`);
        setDeviceFiles([]);
        return;
      }

      // Rerun-with-edit: one job via the caller's override (POST /{jobId}/rerun), which backfills
      // secrets server-side. No playlist / multi-URL fan-out — a rerun re-runs a single job.
      if (submitOverride) {
        const body = {
          ...sharedOptions,
          uri: uris[0] || undefined,
          season: data.season != null ? Number(data.season) : null,
          episode: data.episode != null ? Number(data.episode) : null,
          rename: !!validUrls[0]?.rename,
          fileName: validUrls[0]?.rename ? validUrls[0]?.customName : undefined,
        };
        try {
          const res = await submitOverride(body);
          if (res?.httpStatusCode === 200 || res?.httpStatusCode === 201) {
            notify.success(res?.message || 'Rerun started');
            onSubmitted?.();
          } else {
            notify.error(res?.message || 'Failed to rerun');
          }
        } catch (e) {
          notify.error(e?.response?.data?.message ?? 'Network error');
        }
        return;
      }

      if (isPlaylist) {
        const entries = formatsData?.playlistEntries ?? [];
        const toDownload = entries.filter((e) => playlistSelected.has(e.index));

        if (toDownload.length === 0) {
          notify.warning('Select at least one playlist item');
          return;
        }

        const seasonNumber = data.season != null ? Number(data.season) : null;
        const episodeBase = data.episode != null ? Number(data.episode) : null;

        // ONE job — a single card that downloads + processes every selected item.
        const playlistItems = toDownload.map((entry, i) => ({
          uri: entry.url,
          title: entry.title ?? null,
          // Prefer the source's real season/episode (Hotstar etc. expose these via yt-dlp);
          // fall back to your Season/Episode inputs, then to playlist order.
          season: entry.seasonNumber ?? seasonNumber,
          episode: isTvRecord
            ? (entry.episodeNumber
                ?? (episodeBase != null ? episodeBase + i : entry.index))
            : null,
        }));

        const body = {
          ...sharedOptions,
          uri: toDownload[0].url, // seed so the backend source handler resolves (YOUTUBE)
          playlistItems,
        };

        try {
          const res = await startIngestion(body);

          if (res?.httpStatusCode === 200 || res?.httpStatusCode === 201) {
            notify.success(`Playlist job started (${playlistItems.length} item${playlistItems.length !== 1 ? 's' : ''})`);
            handleReset();
            setActiveTab(1);
            onSubmitted?.();
          } else {
            notify.error(res?.message || 'Failed to start playlist job');
          }
        } catch (e) {
          notify.error(e?.response?.data?.message ?? 'Network error');
        }

        return;
      }

      if (showPerUrlEpisode && uris.length > 1) {
        const seasonNumber = data.season != null ? Number(data.season) : null;

        const jobs = validUrls.map((u) => ({
          ...sharedOptions,
          uris: [u.url],
          season: seasonNumber,
          episode: u.episode != null ? Number(u.episode) : null,
          rename: !!u.rename,
          fileName: u.rename ? u.customName : undefined,
        }));

        const { ok, bad } = await queueJobsSequentially(jobs);

        notify[ok > 0 ? 'success' : 'error'](
          `${ok} job(s) queued${bad ? `, ${bad} failed` : ''}`
        );

        if (ok > 0) {
          handleReset();
          setActiveTab(1);
          onSubmitted?.();
        }

        return;
      }

      const body = {
        ...sharedOptions,
        uris,
        season: data.season != null ? Number(data.season) : null,
        episode: data.episode != null ? Number(data.episode) : null,
        rename: !!validUrls[0]?.rename,
        fileName: validUrls[0]?.rename ? validUrls[0]?.customName : undefined,
      };

      try {
        const res = await startIngestion(body);

        if (res?.httpStatusCode === 200 || res?.httpStatusCode === 201) {
          notify.success(`${res?.data?.length ?? 1} job(s) started`);
          handleReset();
          setActiveTab(1);
          onSubmitted?.();
        } else {
          notify.error(res?.message || 'Failed to start job');
        }
      } catch (e) {
        notify.error(e?.response?.data?.message ?? 'Network error');
      }
    },
    [
      torrentBase64,
      isYtMode,
      isPlaylist,
      formatsData,
      playlistSelected,
      isTvRecord,
      showPerUrlEpisode,
      queueJobsSequentially,
      handleReset,
      setActiveTab,
      duplicateWarnings,
      duplicateOverrides,
      onSubmitted,
      submitOverride,
      sourceMode,
      serverPath,
      deviceFiles,
      fileLocations,
      uploadLocationId,
      uploadManager,
      sourceDuplicateMatches,
      sourceDuplicateOverride,
    ]
  );

  const submitLabel = useMemo(() => {
    if (isSubmitting) return 'Starting…';
    if (isPlaylist) {
      return `Start Playlist · ${playlistSelected.size} item${playlistSelected.size !== 1 ? 's' : ''}`;
    }
    if (sourceMode === 'server') return serverPath ? 'Process server item' : 'Select server item';
    if (sourceMode === 'device') return `Upload & process ${deviceFiles.length || ''}`.trim();
    const count = Math.max(nonEmptyUrlsCount, torrentBase64 ? 1 : 0);
    return `Start ${count > 1 ? `${count} Jobs` : 'Job'}`;
  }, [isSubmitting, isPlaylist, playlistSelected, sourceMode, serverPath, deviceFiles.length, nonEmptyUrlsCount, torrentBase64]);

  const targetCount = sourceMode === 'server'
    ? (serverPath ? 1 : 0)
    : sourceMode === 'device'
      ? deviceFiles.length
      : Math.max(nonEmptyUrlsCount, torrentBase64 ? 1 : 0);

  return (
    <Box
      component="form"
      onSubmit={handleSubmit(onSubmit)}
      noValidate
      sx={
        dialogMode
          ? { px: 0, pt: 0.5, pb: 0.5 }
          : {
              // Full width — the AdminPage already provides the page inset, so the
              // form fills the panel instead of re-centering at a fixed maxWidth.
              px: 0,
              pt: { xs: 0.5, sm: 1 },
              pb: { xs: 10, md: 11 },
            }
      }
    >
      <Stack spacing={{ xs: 1.5, sm: 2 }}>
        <Box
          sx={{
            display: 'grid',
            gap: { xs: 1.5, sm: 2 },
            gridTemplateColumns: dialogMode
              ? '1fr'
              : {
                  xs: '1fr',
                  xl: 'minmax(0, 1.45fr) minmax(340px, 0.9fr)',
                },
          }}
        >
          {/* LEFT COLUMN */}
          <Stack spacing={{ xs: 1.5, sm: 2 }} minWidth={0}>
            {/* Record mapping FIRST */}
            <SectionCard
              title="Record mapping"
              subtitle="Choose record first so TV rules and episode handling are clear"
              icon={<Tv fontSize="small" />}
            >
              <Stack spacing={1.25}>
                <Controller
                  name="record"
                  control={control}
                  render={({ field }) => (
                    <RecordSearch value={field.value} onChange={field.onChange} />
                  )}
                />

                {isTvRecord ? (
                  <>
                    <Divider />
                    <Stack spacing={1}>
                      <Typography variant="caption" color="text.secondary" fontWeight={700}>
                        TV series details
                      </Typography>

                      <Box
                        sx={{
                          display: 'grid',
                          gridTemplateColumns: {
                            xs: showPerUrlEpisode ? '1fr' : '1fr 1fr',
                            sm: showPerUrlEpisode ? '180px 1fr' : '140px 140px',
                          },
                          gap: 1,
                          alignItems: 'start',
                        }}
                      >
                        <Controller
                          name="season"
                          control={control}
                          render={({ field, fieldState }) => (
                            <SeasonPicker
                              seasons={tmdbSeasons}
                              value={field.value ?? null}
                              onChange={field.onChange}
                              error={!!fieldState.error}
                              helperText={fieldState.error?.message
                                || (tmdbSeasons.length ? ' ' : 'Type a number — TMDB has no seasons listed')}
                              sx={{ width: '100%' }}
                            />
                          )}
                        />

                        {!showPerUrlEpisode ? (
                          <Controller
                            name="episode"
                            control={control}
                            render={({ field, fieldState }) => (
                              <EpisodePicker
                                seasons={tmdbSeasons}
                                seasonNumber={season}
                                value={field.value ?? null}
                                onChange={field.onChange}
                                error={!!fieldState.error}
                                helperText={fieldState.error?.message || ' '}
                                sx={{ width: '100%' }}
                              />
                            )}
                          />
                        ) : (
                          <Alert severity="info" sx={{ borderRadius: 2.5 }}>
                            Episode numbers are handled per URL because you added multiple sources.
                          </Alert>
                        )}
                      </Box>
                    </Stack>
                  </>
                ) : null}
              </Stack>
            </SectionCard>

            {/* Source input */}
            <SectionCard
              title="Source input"
              subtitle="Start from a URL, an existing server item, or a background device upload"
              icon={<LinkIcon fontSize="small" />}
              action={
                sourceMode === 'url' && !isYtMode ? (
                  <Button
                    size="small"
                    startIcon={<Add />}
                    onClick={handleAppendUrl}
                    disabled={fields.length >= 20 || isSubmitting}
                    sx={{ borderRadius: 999, minWidth: 0, px: { xs: 1.1, sm: 1.4 } }}
                  >
                    Add URL
                  </Button>
                ) : null
              }
            >
              <Stack spacing={1.1}>
                {!dialogMode && <ToggleButtonGroup
                  value={sourceMode}
                  exclusive
                  onChange={(_, value) => value && setSourceMode(value)}
                  size="small"
                  sx={{ alignSelf: { xs: 'stretch', sm: 'flex-start' }, '& .MuiToggleButton-root': { textTransform: 'none', gap: 0.6, px: 1.4 } }}
                >
                  <ToggleButton value="url"><LinkIcon sx={{ fontSize: 16 }} /> URL / torrent</ToggleButton>
                  <ToggleButton value="server"><InsertDriveFile sx={{ fontSize: 16 }} /> Server file</ToggleButton>
                  <ToggleButton value="device"><CloudUpload sx={{ fontSize: 16 }} /> Upload device</ToggleButton>
                </ToggleButtonGroup>}

                {sourceMode !== 'url' && sourceDuplicateMatches.length > 0 && (
                  <Alert severity={sourceDuplicateOverride ? 'info' : 'warning'} variant="outlined">
                    <Stack direction={{ xs: 'column', sm: 'row' }} spacing={1} alignItems={{ xs: 'stretch', sm: 'center' }}>
                      <Box flex={1} minWidth={0}>
                        <Typography variant="caption" fontWeight={800} display="block">
                          {sourceDuplicateOverride ? 'Duplicate override enabled' : 'Possible duplicate media'}
                        </Typography>
                        {sourceDuplicateMatches.map(({ candidate, match }) => (
                          <Typography key={`${candidate}-${match.id}`} variant="caption" color="text.secondary" display="block" sx={{ wordBreak: 'break-word' }}>
                            {candidate} matches {match.fileName}
                          </Typography>
                        ))}
                      </Box>
                      <Button size="small" onClick={() => setSourceDuplicateOverride(value => !value)}
                        variant={sourceDuplicateOverride ? 'outlined' : 'contained'}>
                        {sourceDuplicateOverride ? 'Undo override' : 'Add anyway'}
                      </Button>
                    </Stack>
                  </Alert>
                )}

                {sourceMode === 'url' ? (
                  <>
                {showPerUrlEpisode ? (
                  <Alert
                    severity="info"
                    icon={<Tv sx={{ fontSize: 18 }} />}
                    sx={{ borderRadius: 2.5 }}
                  >
                    Multiple URLs detected for a TV series — assign the episode number for each URL.
                  </Alert>
                ) : null}

                <AnimatePresence initial={false}>
                  <Stack spacing={0.9}>
                    {fields.map((field, index) => (
                      <UrlRow
                        key={field.id}
                        index={index}
                        control={control}
                        remove={remove}
                        canRemove={fields.length > 1}
                        isYtMode={isYtMode}
                        showPerUrlEpisode={showPerUrlEpisode}
                        tmdbSeasons={tmdbSeasons}
                        watchedSeason={season}
                        compact={isSmDown}
                        duplicateWarning={duplicateWarnings[index]}
                        duplicateAllowed={duplicateOverrides.has(index)}
                        onAllowDuplicate={() => setDuplicateOverrides(current => {
                          const next = new Set(current);
                          if (next.has(index)) next.delete(index);
                          else next.add(index);
                          return next;
                        })}
                      />
                    ))}
                  </Stack>
                </AnimatePresence>

                {/* Torrent upload */}
                <Paper
                  variant="outlined"
                  sx={{
                    mt: 0.25,
                    p: { xs: 1.2, sm: 1.5 },
                    borderRadius: 3,
                    borderStyle: 'dashed',
                    borderColor: S.border,
                    bgcolor: S.inset,
                  }}
                >
                  <Stack
                    direction={{ xs: 'column', sm: 'row' }}
                    spacing={1}
                    alignItems={{ xs: 'stretch', sm: 'center' }}
                    justifyContent="space-between"
                  >
                    <Stack direction="row" spacing={1} alignItems="center" minWidth={0}>
                      <Box
                        sx={{
                          width: 34,
                          height: 34,
                          borderRadius: 2,
                          display: 'grid',
                          placeItems: 'center',
                          bgcolor: T.infoBg,
                          color: T.info,
                          flexShrink: 0,
                        }}
                      >
                        <UploadFile sx={{ fontSize: 19 }} />
                      </Box>
                      <Box minWidth={0}>
                        <Typography variant="body2" fontWeight={700}>
                          Torrent file
                        </Typography>
                        <Typography variant="caption" color="text.secondary">
                          Submit a .torrent without URLs if needed.
                        </Typography>
                      </Box>
                    </Stack>

                    <Box>
                      <input
                        ref={torrentInputRef}
                        type="file"
                        accept=".torrent"
                        style={{ display: 'none' }}
                        onChange={handleTorrentFile}
                      />

                      {torrentFile ? (
                        <Chip
                          icon={<UploadFile sx={{ fontSize: '16px !important' }} />}
                          label={torrentFile.name}
                          onDelete={handleRemoveTorrent}
                          deleteIcon={<Close sx={{ fontSize: '16px !important' }} />}
                          color="info"
                          variant="outlined"
                          sx={{
                            maxWidth: { xs: '100%', sm: 280 },
                            '& .MuiChip-label': {
                              overflow: 'hidden',
                              textOverflow: 'ellipsis',
                            },
                          }}
                        />
                      ) : (
                        <Button
                          variant="outlined"
                          startIcon={<UploadFile />}
                          onClick={() => torrentInputRef.current?.click()}
                          sx={{ borderRadius: 999 }}
                        >
                          Upload .torrent
                        </Button>
                      )}
                    </Box>
                  </Stack>
                </Paper>
                  </>
                ) : sourceMode === 'server' ? (
                  <Paper variant="outlined" sx={{ p: 1.25, borderRadius: 2.5, borderColor: S.border, bgcolor: S.inset }}>
                    <Stack spacing={1}>
                      <Typography variant="body2" fontWeight={750}>Server file or folder</Typography>
                      <Typography variant="caption" color="text.secondary">
                        Media files enter the same extraction, FFmpeg, MediaInfo, and duplicate checks as downloaded jobs.
                      </Typography>
                      <Stack direction={{ xs: 'column', sm: 'row' }} spacing={1} alignItems={{ xs: 'stretch', sm: 'center' }}>
                        <TextField
                          fullWidth
                          size="small"
                          value={serverPath}
                          label="Selected server path"
                          placeholder="Choose a file or folder"
                          InputProps={{ readOnly: true }}
                        />
                        <Button variant="outlined" onClick={() => setServerBrowserOpen(true)} startIcon={<InsertDriveFile />}
                          sx={{ borderRadius: 999, flexShrink: 0, textTransform: 'none' }}>
                          Browse
                        </Button>
                      </Stack>
                    </Stack>
                  </Paper>
                ) : (
                  <Paper variant="outlined" sx={{ p: 1.25, borderRadius: 2.5, borderColor: S.border, borderStyle: 'dashed', bgcolor: S.inset }}>
                    <Stack spacing={1.25}>
                      <Typography variant="body2" fontWeight={750}>Upload from this device</Typography>
                      <Typography variant="caption" color="text.secondary">
                        Files upload in resumable chunks. Processing starts automatically after each upload completes.
                      </Typography>
                      <input
                        ref={deviceInputRef}
                        type="file"
                        multiple
                        accept=".mkv,.mp4,.avi,.mov,.m4v,.webm,.zip,.rar,.7z,.tar"
                        style={{ display: 'none' }}
                        onChange={(event) => setDeviceFiles(Array.from(event.target.files || []))}
                      />
                      <TextField
                        select
                        size="small"
                        label="Upload destination"
                        value={uploadLocationId}
                        onChange={(event) => setUploadLocationId(event.target.value)}
                      >
                        {fileLocations.filter(location => location.enabled && location.available).map(location => (
                          <MenuItem key={location.id} value={location.id}>{location.label}</MenuItem>
                        ))}
                      </TextField>
                      <Button variant="outlined" startIcon={<CloudUpload />} onClick={() => deviceInputRef.current?.click()}
                        sx={{ borderRadius: 999, alignSelf: { xs: 'stretch', sm: 'flex-start' }, textTransform: 'none' }}>
                        Select files
                      </Button>
                      {deviceFiles.length > 0 && (
                        <Stack spacing={0.5}>
                          {deviceFiles.map(file => (
                            <Chip key={`${file.name}-${file.size}`} label={`${file.name} · ${formatSize(file.size)}`}
                              onDelete={() => setDeviceFiles(current => current.filter(item => item !== file))}
                              sx={{ justifyContent: 'space-between' }} />
                          ))}
                        </Stack>
                      )}
                    </Stack>
                  </Paper>
                )}
              </Stack>
            </SectionCard>

            {/* YT formats / playlist */}
            {isYtMode && fetchUrl ? (
              <SectionCard
                title={isPlaylist ? 'Playlist selection' : 'Format selection'}
                subtitle={
                  isPlaylist
                    ? 'Choose playlist items to queue'
                    : 'Choose video/audio formats for yt-dlp sources'
                }
                icon={
                  isPlaylist ? (
                    <PlaylistPlay fontSize="small" />
                  ) : (
                    <VideoSettings fontSize="small" />
                  )
                }
              >
                <Stack spacing={1.25}>
                  <Stack
                    direction={{ xs: 'column', sm: 'row' }}
                    spacing={1}
                    alignItems={{ xs: 'flex-start', sm: 'center' }}
                    justifyContent="space-between"
                  >
                    <Stack direction="row" spacing={1} alignItems="center">
                      {formatsLoading ? (
                        <CircularProgress size={16} sx={{ color: T.teal }} />
                      ) : (
                        <AutoAwesome sx={{ fontSize: 18, color: T.teal }} />
                      )}
                      <Box>
                        <Typography variant="body2" fontWeight={700}>
                          {isPlaylist ? 'Playlist detected' : 'Media formats ready'}
                        </Typography>
                        {formatsData?.title ? (
                          <Typography variant="caption" color="text.secondary">
                            {formatsData.title}
                          </Typography>
                        ) : null}
                      </Box>
                    </Stack>

                    {!isPlaylist ? (
                      <Controller
                        name="audioOnly"
                        control={control}
                        render={({ field }) => (
                          <FormControlLabel
                            sx={{ m: 0 }}
                            control={
                              <Switch
                                checked={!!field.value}
                                onChange={(e) => field.onChange(e.target.checked)}
                                size="small"
                                color="secondary"
                              />
                            }
                            label={
                              <Stack direction="row" spacing={0.75} alignItems="center">
                                <QueueMusic sx={{ fontSize: 16 }} />
                                <Typography variant="caption" fontWeight={700}>
                                  Audio only
                                </Typography>
                              </Stack>
                            }
                          />
                        )}
                      />
                    ) : null}
                  </Stack>

                  {formatsError ? (
                    <Alert severity="error" sx={{ borderRadius: 2.5 }}>
                      {isPlaylist
                        ? 'Failed to fetch playlist. Check the URL and try again.'
                        : 'Failed to fetch formats. Check the URL and try again.'}
                    </Alert>
                  ) : null}

                  {isPlaylist ? (
                    <Stack spacing={1.5}>
                      <Controller
                        name="videoQuality"
                        control={control}
                        render={({ field }) => (
                          <TextField
                            {...field}
                            value={field.value ?? 'best'}
                            select
                            size="small"
                            fullWidth
                            label="Quality"
                            helperText="Applied to every selected item (itags differ per video, so a fixed quality is used)"
                          >
                            <MenuItem value="best">Best available</MenuItem>
                            <MenuItem value="2160">2160p (4K)</MenuItem>
                            <MenuItem value="1080">1080p</MenuItem>
                            <MenuItem value="720">720p</MenuItem>
                            <MenuItem value="480">480p</MenuItem>
                          </TextField>
                        )}
                      />
                      <PlaylistPicker
                        entries={formatsData?.playlistEntries ?? []}
                        selected={playlistSelected}
                        onChange={setPlaylistSelected}
                        loading={formatsLoading}
                      />
                    </Stack>
                  ) : (
                    <YtFormatPicker
                      formatsData={formatsData}
                      loading={formatsLoading}
                      audioOnly={audioOnly}
                      selectedVideo={videoITag}
                      selectedAudio={audioITag}
                      onSelectVideo={(id) => setValue('videoITag', id)}
                      onSelectAudio={(id) => setValue('audioITag', id)}
                    />
                  )}
                </Stack>
              </SectionCard>
            ) : null}
          </Stack>

          {/* RIGHT COLUMN */}
          <Stack spacing={{ xs: 1.5, sm: 2 }} minWidth={0}>
            <SectionCard
              title="Options"
              subtitle="Authentication, extraction and output behavior"
              icon={<LockReset fontSize="small" />}
            >
              <Stack spacing={1.1}>
                {/* HTTP Auth */}
                <Controller
                  name="useAuth"
                  control={control}
                  render={({ field }) => (
                    <OptionTile
                      icon={<Lock sx={{ fontSize: 18 }} />}
                      title="Protected URL"
                      subtitle="Use credentials for authenticated sources"
                      checked={!!field.value}
                      onChange={(e) => field.onChange(e.target.checked)}
                    >
                      <Stack
                        direction={{ xs: 'column', sm: 'row' }}
                        spacing={1}
                        mt={0.25}
                      >
                        <Controller
                          name="username"
                          control={control}
                          render={({ field: userField }) => (
                            <TextField
                              {...userField}
                              size="small"
                              label="Username"
                              fullWidth
                            />
                          )}
                        />

                        <Controller
                          name="password"
                          control={control}
                          render={({ field: passField }) => (
                            <TextField
                              {...passField}
                              size="small"
                              label="Password"
                              type={showPassword ? 'text' : 'password'}
                              fullWidth
                              InputProps={{
                                endAdornment: (
                                  <InputAdornment position="end">
                                    <Button
                                      size="small"
                                      onClick={() => setShowPassword((v) => !v)}
                                      sx={{ minWidth: 0, px: 1 }}
                                    >
                                      {showPassword ? 'Hide' : 'Show'}
                                    </Button>
                                  </InputAdornment>
                                ),
                              }}
                            />
                          )}
                        />
                      </Stack>
                    </OptionTile>
                  )}
                />

                {/* Archive password — archives auto-extract; this is only for protected ones */}
                <Controller
                  name="extract"
                  control={control}
                  render={({ field }) => (
                    <OptionTile
                      icon={<Archive sx={{ fontSize: 18 }} />}
                      title="Password-protected archive"
                      subtitle="ZIP / RAR / 7z extract automatically — turn on only to enter a password"
                      checked={!!field.value}
                      onChange={(e) => field.onChange(e.target.checked)}
                    >
                      <Controller
                        name="zipPwd"
                        control={control}
                        render={({ field: pwdField, fieldState }) => (
                          <TextField
                            {...pwdField}
                            label="Archive password"
                            type={showZipPassword ? 'text' : 'password'}
                            size="small"
                            fullWidth
                            error={!!fieldState.error}
                            helperText={
                              fieldState.error?.message ||
                              'Leave blank if the archive does not have a password'
                            }
                            InputProps={{
                              startAdornment: (
                                <InputAdornment position="start">
                                  <LockOutlined sx={{ fontSize: 16, color: 'text.disabled' }} />
                                </InputAdornment>
                              ),
                              endAdornment: (
                                <InputAdornment position="end">
                                  <Button
                                    size="small"
                                    onClick={() => setShowZipPassword((v) => !v)}
                                    sx={{ minWidth: 0, px: 1 }}
                                  >
                                    {showZipPassword ? 'Hide' : 'Show'}
                                  </Button>
                                </InputAdornment>
                              ),
                            }}
                          />
                        )}
                      />
                    </OptionTile>
                  )}
                />

                {/* Interactive track review */}
                <Controller
                  name="reviewTracks"
                  control={control}
                  render={({ field }) => (
                    <OptionTile
                      icon={<Subtitles sx={{ fontSize: 18 }} />}
                      title="Review tracks after download"
                      subtitle="Pick which audio/subtitle languages to keep before processing"
                      checked={!!field.value}
                      onChange={(e) => field.onChange(e.target.checked)}
                    >
                      <Alert severity="info" sx={{ borderRadius: 2.5, mt: 0.25 }}>
                        After the download finishes, the job pauses on the live tab and asks you to
                        choose tracks — meanwhile other jobs keep running. If you don&apos;t respond in
                        time, the smart default (keep priority languages) is applied automatically.
                      </Alert>
                    </OptionTile>
                  )}
                />

                {/* Summary */}
                <Paper
                  variant="outlined"
                  sx={{
                    borderRadius: 3,
                    p: 1.25,
                    borderColor: S.border,
                    bgcolor: S.inset,
                  }}
                >
                  <Stack spacing={0.75}>
                    <Typography variant="body2" fontWeight={800}>
                      Current summary
                    </Typography>

                    <Stack direction="row" flexWrap="wrap" gap={0.75}>
                      <Chip
                        size="small"
                        label={`URLs: ${nonEmptyUrlsCount}`}
                        variant="outlined"
                      />
                      <Chip
                        size="small"
                        label={`Torrent: ${torrentFile ? 'Yes' : 'No'}`}
                        variant="outlined"
                      />
                      <Chip
                        size="small"
                        label={`Mode: ${isYtMode ? (isPlaylist ? 'Playlist' : 'yt-dlp') : 'Standard'
                          }`}
                        variant="outlined"
                      />
                      {isYtMode && !isPlaylist ? (
                        <Chip
                          size="small"
                          label={`Audio only: ${audioOnly ? 'Yes' : 'No'}`}
                          variant="outlined"
                        />
                      ) : null}
                      {isTvRecord ? (
                        <Chip
                          size="small"
                          label={`Season: ${season || '-'} / Episode: ${showPerUrlEpisode ? 'Per URL' : episode || '-'
                            }`}
                          variant="outlined"
                        />
                      ) : null}
                    </Stack>
                  </Stack>
                </Paper>
              </Stack>
            </SectionCard>
          </Stack>
        </Box>

        {/* Action bar — inline (in a dialog) or sticky/fixed (full page) */}
        {dialogMode ? (
          <Stack
            direction="row"
            spacing={1}
            justifyContent="flex-end"
            sx={{ pt: 0.5, flexWrap: 'wrap', gap: 1 }}
          >
            {onCancel ? (
              <Button
                variant="text"
                onClick={onCancel}
                disabled={isSubmitting}
                sx={{ borderRadius: 999 }}
              >
                Cancel
              </Button>
            ) : null}
            <Button
              variant="outlined"
              startIcon={<Clear />}
              onClick={handleReset}
              disabled={isSubmitting}
              sx={{ borderRadius: 999 }}
            >
              Reset
            </Button>
            <Button
              type="submit"
              variant="contained"
              startIcon={
                isSubmitting ? (
                  <CircularProgress size={16} color="inherit" />
                ) : (
                  <Send />
                )
              }
              disabled={isSubmitting}
              sx={{ borderRadius: 999, fontWeight: 700 }}
            >
              {submitLabel}
            </Button>
          </Stack>
        ) : (
        <Paper
          elevation={0}
          sx={{
            position: 'fixed',

            // MOBILE (bottom full width)
            left: { xs: 8, sm: 16 },
            right: { xs: 8, sm: 16 },

            // DESKTOP (right sidebar) — aligned to the AdminPage maxWidth (1440)
            ...(isLgUp && {
              left: 'auto',
              width: 360,
              right: {
                xl: 'calc((100vw - 1440px) / 2 + 24px)',
                lg: 32,
              },
            }),

            bottom: { xs: 8, md: 16 },

            zIndex: theme.zIndex.appBar,

            borderRadius: 3,
            px: { xs: 1, sm: 1.5 },
            py: { xs: 1, sm: 1.25 },

            // Flat solid surface — no glass / backdrop blur / gradient. A neutral
            // shadow keeps the floating bar separated from the content underneath.
            border: `1px solid ${S.border}`,
            bgcolor: S.card,
            boxShadow: '0 6px 22px rgba(0,0,0,0.18)',
          }}
        >
          {isLgUp ? (
            <Stack spacing={1.25}>
              <Stack spacing={0.6}>
                <Chip
                  size="small"
                  color="primary"
                  variant="outlined"
                  label={
                    isPlaylist
                      ? `${playlistSelected.size} selected`
                      : `${targetCount} job target${targetCount !== 1 ? 's' : ''
                      }`
                  }
                />

                {isYtMode && (
                  <Chip
                    size="small"
                    variant="outlined"
                    label={isPlaylist ? 'Playlist queue' : 'Format ready'}
                  />
                )}
              </Stack>

              <Divider />

              <Stack spacing={1}>
                <Button
                  fullWidth
                  variant="outlined"
                  startIcon={<Clear />}
                  onClick={handleReset}
                  disabled={isSubmitting}
                  sx={{ borderRadius: 999 }}
                >
                  Clear
                </Button>

                <Button
                  fullWidth
                  variant="contained"
                  startIcon={
                    isSubmitting ? (
                      <CircularProgress size={16} color="inherit" />
                    ) : (
                      <Send />
                    )
                  }
                  disabled={isSubmitting}
                  sx={{ borderRadius: 999, fontWeight: 700 }}
                >
                  {submitLabel}
                </Button>
              </Stack>
            </Stack>
          ) : (
            /* ✅ MOBILE COMPACT (horizontal layout) */
            <Stack
              direction="row"
              spacing={1}
              alignItems="center"
              justifyContent="space-between"
            >
              {/* ✅ summary minimized */}
              <Chip
                size="small"
                color="primary"
                variant="outlined"
                sx={{ flexShrink: 0 }}
                label={
                  isPlaylist
                    ? `${playlistSelected.size}`
                    : `${targetCount}`
                }
              />

              {/* ✅ actions inline */}
              <Stack direction="row" spacing={1} flex={1} justifyContent="flex-end">
                <Button
                  variant="outlined"
                  size="small"
                  onClick={handleReset}
                  disabled={isSubmitting}
                  startIcon={<Clear />}
                  sx={{
                    borderRadius: 999,
                    minWidth: 70,
                    px: 1,
                  }}
                >
                  Clear
                </Button>

                <Button
                  type="submit"
                  size="small"
                  variant="contained"
                  disabled={isSubmitting}
                  startIcon={<Send />}
                  sx={{
                    borderRadius: 999,
                    px: 1.5,
                    minWidth: 90,
                    fontWeight: 700,
                  }}
                >
                  {isSubmitting ? '...' : 'Start'}
                </Button>
              </Stack>
            </Stack>
          )}
        </Paper>
        )}
      </Stack>
      <FileBrowserDialog
        open={serverBrowserOpen}
        onClose={() => setServerBrowserOpen(false)}
        folderMode
        title="Select server file or folder"
        onSelect={async (item) => {
          try {
            if (item.directory) {
              const [absolute, listing] = await Promise.all([
                resolveServerPath(item.root, item.subPath),
                listServerMediaNames(item.root, item.subPath),
              ]);
              setServerPath(absolute);
              setServerFileNames(listing);
            } else {
              setServerPath(item.path);
              setServerFileNames([item.name]);
            }
          } catch {
            notify.error('Could not resolve the selected server path');
          }
          setServerBrowserOpen(false);
        }}
      />
    </Box>
  );
}
