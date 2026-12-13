import axiosInstance from '../../../shared/components/ui/utils/AxiosInstants';

/* ─── USER APIS ─────────────────────────────────────────────────── */

export const getAllUsers = ({ page = 0, size = 25, search = '', role = '', sortBy = 'userId', sortDir = 'desc' } = {}) =>
  axiosInstance.get('/api/user/all', {
    params: {
      page, size, sortBy, sortDir,
      ...(search && { search }),
      ...(role && role !== 'ALL' && { role }),
    },
  }).then(r => r.data.data);

export const getUserById = (userId) =>
  axiosInstance.get(`/api/user/${userId}`).then(r => r.data.data);

export const createUser = (body) =>
  axiosInstance.post('/api/user', body).then(r => r.data.data);

export const bulkCreateUsers = (body) =>
  axiosInstance.post('/api/user/bulk', body).then(r => r.data.data);

export const updateUser = (userId, body) =>
  axiosInstance.put(`/api/user/${userId}`, body).then(r => r.data.data);

export const updateUserRole = (userId, roleId) =>
  axiosInstance.patch(`/api/user/${userId}/role`, null, { params: { roleId } }).then(r => r.data.data);

export const deleteUser = (userId) =>
  axiosInstance.delete(`/api/user/${userId}`).then(r => r.data);

export const changePassword = (body) =>
  axiosInstance.patch('/api/user/change-password', body).then(r => r.data);

export const searchUsers = (q, limit = 5) =>
  axiosInstance.get('/api/user/search', { params: { q, limit } }).then(r => r.data.data);

/** Admin resets another user's password (dedicated endpoint — no full-profile payload). */
export const adminSetPassword = (userId, password) =>
  axiosInstance.patch(`/api/user/${userId}/password`, { password }).then(r => r.data);

/** Active refresh-token sessions + login history for a user. */
export const getUserSessions = (userId) =>
  axiosInstance.get(`/api/user/${userId}/sessions`).then(r => r.data.data);

/** Revoke all of a user's refresh-token sessions (force logout everywhere). */
export const revokeUserSessions = (userId) =>
  axiosInstance.delete(`/api/user/${userId}/sessions`).then(r => r.data);

/** Enable or disable a user. Disabling also revokes their sessions and access tokens. */
export const setUserStatus = (userId, enabled) =>
  axiosInstance.patch(`/api/user/${userId}/status`, null, { params: { enabled } }).then(r => r.data);

/** Lock or unlock a user. Locking revokes their sessions the same way disabling does. */
export const setUserLocked = (userId, locked) =>
  axiosInstance.patch(`/api/user/${userId}/lock`, null, { params: { locked } }).then(r => r.data);

/** Revoke ONE session. `familyId` is the rotation family id from {@link getUserSessions}. */
export const revokeUserSession = (userId, familyId) =>
  axiosInstance.delete(`/api/user/${userId}/sessions/${encodeURIComponent(familyId)}`).then(r => r.data);

/** Detach the Google identity. Refused when Google is the only way into the account. */
export const unlinkGoogle = (userId) =>
  axiosInstance.delete(`/api/user/${userId}/google`).then(r => r.data);

/** Drop every biometric enrollment — another way in that survives a password reset. */
export const revokeBiometricDevices = (userId) =>
  axiosInstance.delete(`/api/user/${userId}/biometric-devices`).then(r => r.data);

/** Drop every push registration, so notifications stop reaching an old device. */
export const revokePushTokens = (userId) =>
  axiosInstance.delete(`/api/user/${userId}/push-tokens`).then(r => r.data);

/** Erase the account and its data immediately, skipping the 30-day grace window. */
export const purgeUser = (userId) =>
  axiosInstance.delete(`/api/user/${userId}/purge`).then(r => r.data);

/** Cancel a pending deletion before the grace window elapses. */
export const restoreUser = (userId) =>
  axiosInstance.post(`/api/user/${userId}/restore`).then(r => r.data);

/* ─── RECORD APIS ───────────────────────────────────────────────── */

export const getRecordsTable = (params) =>
  axiosInstance.get('/api/cinema/admin/catalog/table', { params }).then(r => r.data.data);

export const createRecord = (body) =>
  axiosInstance.post('/api/cinema/admin/catalog', body).then(r => r.data.data);

/** Set a record's visibility: DRAFT | PUBLISHED | UNLISTED. */
export const setRecordVisibility = (id, visibility) =>
  axiosInstance
    .patch(`/api/cinema/admin/catalog/${id}/visibility`, null, { params: { visibility } })
    .then(r => r.data.data);

export const updateRecord = (id, body) =>
  axiosInstance.put(`/api/cinema/admin/catalog/${id}`, body).then(r => r.data.data);

export const generateRecordEditorial = (id, overwrite = false) =>
  axiosInstance
    .post(`/api/cinema/admin/catalog/${id}/editorial/generate`, null, { params: { overwrite } })
    .then(r => r.data.data);

/** Re-fetch this record's data from TMDB and update the DB. */
export const refreshRecordFromTmdb = (id) =>
  axiosInstance.post(`/api/cinema/admin/catalog/${id}/refresh`).then(r => r.data.data);

export const deleteRecord = (id) =>
  axiosInstance.delete(`/api/cinema/admin/catalog/${id}`).then(r => r.data);

// Quick add/remove by tagType (used by RecordTagsInline and RecordEditModal).
// These now hit TagAdminController rather than the catalog controller: the old
// /catalog/{id}/tags pair duplicated these without the automatic-tag guard, so the inline chip
// could write to a tag the scheduler then wiped. Adding to an AUTO tag now returns 400.
export const addRecordTag = (recordId, body) =>
  axiosInstance.post(`/api/cinema/admin/tags/record/${recordId}`, body).then(r => r.data.data);

export const removeRecordTag = (recordId, tagType) =>
  axiosInstance.delete(`/api/cinema/admin/tags/record/${recordId}/${tagType}`).then(r => r.data);


/* ─── TMDB SEARCH & DETAIL ──────────────────────────────────────── */

/** → { page, totalPages, totalResults, results: TmdbSearchItemDto[] } */
export const searchTmdb = ({ type, query, year, page = 1, language = 'en-US', signal }) =>
  axiosInstance.get('/api/cinema/admin/tmdb/search', { params: { type, query, year, page, language }, signal }).then(r => r.data.data);

export const getTmdbDetail = (type, tmdbId) => {
  const seg = type === 'MOVIE' ? 'movies' : 'tv';
  return axiosInstance.get(`/api/cinema/admin/tmdb/${seg}/${tmdbId}`).then(r => {
    // ApiResponse.success === false means a backend error slipped through as 2xx
    // (e.g. Jackson cut the body short after the 200 status was committed).
    // Throw so TanStack Query records it as an error, not as blank/null data.
    if (!r.data?.success) throw new Error(r.data?.message ?? 'Request failed');
    return r.data.data;
  });
};

/* ─── RECORD DETAIL ─────────────────────────────────────────────── */

export const getAdminRecordDetail = (recordId) =>
  axiosInstance.get(`/api/cinema/admin/catalog/${recordId}`).then(r => r.data.data);

/* ─── MEDIA FILES ───────────────────────────────────────────────── */

export const getMediaFiles = (recordId) =>
  axiosInstance.get(`/api/media/info/record/${recordId}`).then(r => r.data.data);

export const deleteMediaFile = (filePath) =>
  axiosInstance.delete('/api/media/info/path', { params: { path: filePath } }).then(r => r.data);

export const rescanMediaFile = (id) =>
  axiosInstance.post(`/api/media/info/${id}/rescan`).then(r => r.data.data);

export const seedMediaFiles = (recordId) =>
  axiosInstance.post(`/api/media/info/seed/${recordId}`).then(r => r.data.data);

// Paginated media files list — returns Spring Page { content, totalElements, totalPages, number, last }
export const getMediaFilesPaged = (params) =>
  axiosInstance.get('/api/admin/media/files', { params }).then(r => r.data.data ?? r.data);

// Aggregate stats — fast, no track data
export const getMediaFilesStats = () =>
  axiosInstance.get('/api/admin/media/files/stats').then(r => r.data.data);

// Full detail for a single file — includes all tracks + rawMediaInfo
export const getMediaFileDetail = (id) =>
  axiosInstance.get(`/api/admin/media/files/${id}`).then(r => r.data.data);

export const deleteMediaFileById = (id, purge = false) =>
  axiosInstance.delete(`/api/admin/media/files/${id}`, { params: { purge } }).then(r => r.data);

export const bulkDeleteMediaFiles = (ids, purge = false) =>
  axiosInstance.delete('/api/admin/media/files', { data: ids, params: { purge } }).then(r => r.data);

export const cleanupOrphanedFiles = () =>
  axiosInstance.post('/api/admin/media/files/cleanup').then(r => r.data);

export const repairAllSymlinks = (dryRun = false) =>
  axiosInstance.post(`/api/admin/media/symlinks/repair?dryRun=${dryRun}`).then(r => r.data);

export const repairSymlink = (fileId) =>
  axiosInstance.post(`/api/admin/media/symlinks/repair/${fileId}`).then(r => r.data);

export const rebuildAllSymlinks = () =>
  axiosInstance.post('/api/admin/media/symlinks/rebuild').then(r => r.data);

export const scanStreamMigration = () =>
  axiosInstance.post('/api/ingestion/migrate/scan-stream').then(r => r.data);

export const linkMediaFileToRecord = (mediaFileId, recordId) =>
  axiosInstance.patch(`/api/media/info/${mediaFileId}/link-record`, null, { params: { recordId } }).then(r => r.data);

// Returns the updated MediaFileDto so the caller can reflect it immediately.
export const updateMediaFileEpisode = (id, season, episode) =>
  axiosInstance.patch(`/api/admin/media/files/${id}/episode`, null, { params: { season, episode } })
    .then(r => r.data?.data ?? r.data);

// (Re)generate the scrub-preview storyboard sprite for a single file (async on server).
export const generateStoryboard = (id) =>
  axiosInstance.post(`/api/admin/media/files/${id}/storyboard`).then(r => r.data);

/* ─── TAG ADMIN ─────────────────────────────────────────────────── */

export const getTagSummary = () =>
  axiosInstance.get('/api/cinema/admin/tags/summary').then(r => r.data.data);

export const getRecordsByTag = (tagType, params) =>
  axiosInstance.get(`/api/cinema/admin/tags/${tagType}/records`, { params }).then(r => r.data.data);

export const bulkAddTag = (tagType, recordIds, priority = 50) =>
  axiosInstance.post(`/api/cinema/admin/tags/${tagType}/bulk-add`, { recordIds, priority }).then(r => r.data.data);

export const bulkRemoveTag = (tagType, recordIds) =>
  axiosInstance.delete(`/api/cinema/admin/tags/${tagType}/bulk-remove`, { data: { recordIds } }).then(r => r.data.data);

export const recalculateTag = (tagType) =>
  axiosInstance.post(`/api/cinema/admin/tags/${tagType}/recalculate`).then(r => r.data);

export const recalculateAllTags = () =>
  axiosInstance.post('/api/cinema/admin/tags/recalculate-all').then(r => r.data);

/* ─── TAG DEFINITIONS ───────────────────────────────────────────── */

export const getTagDefinitions = () =>
  axiosInstance.get('/api/cinema/admin/tags/definitions').then(r => r.data.data);

export const updateTagDefinition = (tagType, body) =>
  axiosInstance.put(`/api/cinema/admin/tags/definitions/${tagType}`, body).then(r => r.data.data);

/**
 * Creates an admin-curated tag. Body: { name, displayName, description, defaultSort, defaultDirection }.
 * `name` is slugged to UPPER_SNAKE server-side; the tag is always manual (no strategy computes it).
 */
export const createTagDefinition = (body) =>
  axiosInstance.post('/api/cinema/admin/tags/definitions', body).then(r => r.data.data);

/**
 * Dry-runs a tag rule and reports how many records it would tag, writing nothing.
 * Body: { rule, limit } → { matched, recordIds, cappedAt }.
 */
export const previewTagRule = (rule, limit = 60) =>
  axiosInstance.post('/api/cinema/admin/tags/definitions/preview', { rule, limit })
    .then(r => r.data.data);

/** Deletes an admin-created tag and untags every record. Built-in tags are refused (400). */
export const deleteTagDefinition = (tagType) =>
  axiosInstance.delete(`/api/cinema/admin/tags/definitions/${tagType}`).then(r => r.data.data);

/** Returns { sortFields, ruleTypes, pageTypes, recordTypes, tagTypes } */
export const getRailMetadata = () =>
  axiosInstance.get('/api/cinema/admin/tags/rail-metadata').then(r => r.data.data);

/* ─── RAILS ─────────────────────────────────────────────────────── */

export const getRails = (pageType) =>
  axiosInstance.get('/api/cinema/rails', { params: pageType ? { pageType } : undefined }).then(r => r.data.data);

export const createRail = (body) =>
  axiosInstance.post('/api/cinema/rails', body).then(r => r.data.data);

export const updateRail = (id, body) =>
  axiosInstance.put(`/api/cinema/rails/${id}`, body).then(r => r.data.data);

export const deleteRail = (id) =>
  axiosInstance.delete(`/api/cinema/rails/${id}`).then(r => r.data);

/**
 * Saves a new rail order in ONE request.
 *
 * Previously this fired a full PUT per rail — dragging one rail in a 30-rail list sent 30 requests,
 * each rewriting that rail's entire JSON rule, and a partial failure left priorities inconsistent.
 * The batch endpoint touches only `priority`, in a single transaction.
 */
export const reorderRails = (orderedRails) =>
  axiosInstance
    .patch('/api/cinema/rails/reorder',
      orderedRails.map((rail, i) => ({ id: rail.id, priority: i })))
    .then(r => r.data.data);

/* ─── TMDB SYNC ─────────────────────────────────────────────── */

export const getTmdbSyncStats = () =>
  axiosInstance.get('/api/cinema/admin/tmdb/sync/stats').then(r => r.data.data);

export const getTmdbSyncRecords = (params) =>
  axiosInstance.get('/api/cinema/admin/tmdb/sync/records', { params }).then(r => r.data.data);

export const triggerTmdbSync = (type) =>
  axiosInstance.post('/api/cinema/admin/tmdb/sync/trigger', null, {
    params: type ? { type } : undefined,
  }).then(r => r.data);

export const retryTmdbSync = (id) =>
  axiosInstance.post(`/api/cinema/admin/tmdb/sync/retry/${id}`).then(r => r.data);

export const forceTmdbSync = (type) =>
  axiosInstance.post('/api/cinema/admin/tmdb/sync/force', null, {
    params: type ? { type } : undefined,
  }).then(r => r.data);

/* ─── REDIS CACHE ───────────────────────────────────────────── */

export const getRedisInfo = () =>
  axiosInstance.get('/api/admin/redis/info').then(r => r.data.data);

export const getRedisKeys = (params) =>
  axiosInstance.get('/api/admin/redis/keys', { params }).then(r => r.data.data);

export const getRedisKey = (key) =>
  axiosInstance.get('/api/admin/redis/key', { params: { key } }).then(r => r.data.data);

export const setRedisKey = (body) =>
  axiosInstance.post('/api/admin/redis/key', body).then(r => r.data);

export const updateRedisKey = (key, value) =>
  axiosInstance.put('/api/admin/redis/key', { value }, { params: { key } }).then(r => r.data);

export const updateRedisTtl = (key, ttlSeconds) =>
  axiosInstance.patch('/api/admin/redis/key/ttl', null, { params: { key, ttlSeconds } }).then(r => r.data);

export const deleteRedisKey = (key) =>
  axiosInstance.delete('/api/admin/redis/key', { params: { key } }).then(r => r.data);

export const deleteRedisKeys = (keys) =>
  axiosInstance.delete('/api/admin/redis/keys', { data: keys }).then(r => r.data);

export const flushRedisKeys = ({ pattern, confirm }) =>
  axiosInstance.delete('/api/admin/redis/flush', { params: { pattern, confirm } }).then(r => r.data);

/* ─── SYSTEM INFO ───────────────────────────────────────────── */

export const getServerInfo = () =>
  axiosInstance.get('/api/server/info').then(r => r.data.data);

export const getServerInfoQuick = () =>
  axiosInstance.get('/api/server/info/quick').then(r => r.data.data);

export const getServerHealth = () =>
  axiosInstance.get('/api/server/health').then(r => r.data.data);

export const refreshServerInfoCache = () =>
  axiosInstance.post('/api/server/cache/refresh').then(r => r.data);

// The host's `dbworldctl doctor` report. Always 200: `available: false` + `reason` when the
// server has no report (every dev box), so the page can say why instead of erroring.
export const getHostHealth = () =>
  axiosInstance.get('/api/server/host-health').then(r => r.data.data);

// Server actions, run as root by the host's action broker; the app only queues them. The list
// is always 200: `available: false` + `reason` on a server without the broker (every dev box).
export const getHostActions = () =>
  axiosInstance.get('/api/server/host-actions').then(r => r.data.data);

export const getHostAction = (id) =>
  axiosInstance.get(`/api/server/host-actions/${encodeURIComponent(id)}`).then(r => r.data.data);

// Resolves to { id, status: 'queued' }. A broken rule is a 400 with a readable message, another
// power request still queued is a 409, no broker is a 503.
export const submitHostAction = ({ action, args = {}, confirm }) =>
  axiosInstance.post('/api/server/host-actions', { action, args, confirm }).then(r => r.data.data);

export const getHostPower = () =>
  axiosInstance.get('/api/server/host-power').then(r => r.data.data);

/* ─── APP DEVICES (Android version adoption) ───────────────────────── */

export const getAppDeviceSummary = () =>
  axiosInstance.get('/api/admin/app-devices/summary').then(r => r.data.data);

export const getAppDevices = () =>
  axiosInstance.get('/api/admin/app-devices').then(r => r.data.data);

// These endpoints report a refusal (cooldown, bad input) as success:false in a 200 body.
const unwrapOrThrow = (r) => {
  if (r.data?.success === false) throw Object.assign(new Error(r.data.message), { response: r });
  return r.data.data;
};

/** scope: 'BEHIND' (every outdated install) | 'REQUIRED' (only installs below the minimum). */
export const remindAppUpdate = (scope) =>
  axiosInstance.post('/api/admin/app-devices/remind', { scope }).then(unwrapOrThrow);

export const updateLiveRollout = ({ percent, paused, reason }) =>
  axiosInstance.put('/api/admin/app-devices/rollout', { percent, paused, reason }).then(unwrapOrThrow);

export const getAppReleasePolicy = () =>
  axiosInstance.get('/api/admin/app-releases/policies').then(unwrapOrThrow);

export const updateAppReleasePolicy = (versionCode, body) =>
  axiosInstance.put(`/api/admin/app-releases/policies/${versionCode}`, body).then(unwrapOrThrow);

export const promoteAppRelease = (versionCode, body = undefined) =>
  axiosInstance.post(`/api/admin/app-releases/policies/${versionCode}/promote`, body).then(unwrapOrThrow);

export const restrictAppRelease = (versionCode, body = undefined) =>
  axiosInstance.post(`/api/admin/app-releases/policies/${versionCode}/restrict`, body).then(unwrapOrThrow);

export const restoreAppReleasePolicy = (versionCode, body = undefined) =>
  axiosInstance.post(`/api/admin/app-releases/policies/${versionCode}/restore`, body).then(unwrapOrThrow);

export const withdrawLiveBundle = (body = undefined) =>
  axiosInstance.post('/api/admin/app-devices/live-bundle/withdraw', body).then(unwrapOrThrow);

export const getAppBundleWithdrawal = () =>
  axiosInstance.get('/api/admin/app-devices/live-bundle/withdrawal').then(unwrapOrThrow);

export const getAppReleaseHistory = (cursor) =>
  axiosInstance.get('/api/admin/app-devices/history', {
    params: cursor ? { cursor } : undefined,
  }).then(unwrapOrThrow);

export const getAppDeviceDetail = (installId) =>
  axiosInstance.get(`/api/admin/app-devices/${encodeURIComponent(installId)}`).then(unwrapOrThrow);

export const getAppDeviceDiagnostics = () =>
  axiosInstance.get('/api/admin/app-devices/diagnostics').then(unwrapOrThrow);
