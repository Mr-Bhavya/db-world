export function resolveJobDetails(data, job) {
  const persisted = data?.persisted || {};
  const live = { ...job, ...persisted, ...data?.live };
  const params = data?.params || {};
  live.fileName = data?.live?.fileName || persisted.fileName || job?.fileName;
  live.recordName = data?.live?.recordName || params.record?.name || job?.recordName;
  live.startTime = live.startTime ?? persisted.startedAt ?? job?.startedAt;
  live.completedAt = live.completedAt ?? job?.completedAt;
  if (live.wallTimeMs == null && live.startTime && live.completedAt) {
    live.wallTimeMs = Math.max(0, new Date(live.completedAt) - new Date(live.startTime));
  }
  const terminal = ['SUCCESS', 'COMPLETED', 'FAILED', 'CANCELLED'].includes(live.status);
  const progress = live.progress || {};
  const downloadPhase = progress.phase == null
    ? live.step === 'DOWNLOAD'
    : progress.phase === 'downloading' || progress.phase.startsWith('aria2-');
  const transfer = live.transfer || (downloadPhase ? progress : {
    downloaded: persisted.downloadedBytes ?? job?.downloadedBytes,
    total: persisted.totalBytes ?? job?.totalBytes,
  });
  return { live, params, transfer, terminal, isDownloading: !terminal && downloadPhase };
}
