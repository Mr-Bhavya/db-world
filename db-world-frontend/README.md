# DB World — Frontend

React 18 SPA built with Vite 6. Served as static files by Nginx in production; runs against the backend API via the dev server in development. Also packaged as a self-updating Android app via Capacitor.

---

## Tech Stack

| Library | Purpose |
|---|---|
| React 18 + Vite 6 | UI framework and build tool |
| MUI v7 + Emotion | Component library and styling |
| MUI X (Charts, Data Grid, Date Pickers) | Tables, charts, date pickers |
| TanStack Query v5 | Server state, caching, pagination |
| React Hook Form + Zod | Forms and validation |
| Zustand | Client-side global state |
| Framer Motion | Animations |
| Notistack | Toast notifications |
| Capacitor 7 | Android app wrapper |
| Axios | HTTP client |
| pdfjs-dist · Leaflet | PDF viewer · maps |

---

## Prerequisites

- Node.js 20+
- npm 10+
- Backend running on `http://localhost:8080` (or set `VITE_API_BASE_URL`)

---

## Setup

```bash
cd db-world-frontend
npm install
```

### Environment files

The app reads env files from `../runtime/` (one level above `db-world-frontend`):

```
runtime/
├── .env.local        # local development
└── .env.production   # production build (lives at /etc/dbworld/ on the server)
```

Minimum required variable:

```env
VITE_API_BASE_URL=http://localhost:8080
```

---

## Development

```bash
# Vite dev server — proxies /api/* to VITE_API_BASE_URL
npm run dev

# With explicit local env file
npm run dev:local
```

The dev server binds to `0.0.0.0:3000` and is reachable from other devices on the same network, which is useful for testing on a physical Android device.

Mock middleware is active in dev mode for:
- `GET /api/stream/media-info/:recordId`
- `GET /api/cinema/catalog/searches`
- `GET /api/stream/search`

---

## Build

```bash
# Production build (reads ../runtime/.env.production)
npm run build:production

# Local build (reads ../runtime/.env.local)
npm run build:local

# Output: dist/
```

The `dist/` folder is published by CI ([`release.yml`](../.github/workflows/release.yml)) and deployed to the server's Nginx web root by [`deploy.yml`](../.github/workflows/deploy.yml) (see [docs/RELEASING.md](../docs/RELEASING.md)). It is **not** bundled into the backend WAR.

---

## Project Structure

```
src/
├── app/              # App shell, routing, global layout
├── features/
│   ├── adminv2/      # Admin console (User Mgmt, TMDB Sync, Ingestion, Logs)
│   ├── auth/         # Login, registration, profile, login history
│   ├── cinema/       # Browse, record detail, streaming player
│   ├── games/        # Browser games
│   ├── password-manager/
│   ├── users/        # User settings
│   └── weather/
├── shared/           # Shared hooks, components, utilities
├── platform/         # Capacitor / Android bridge code
├── assets/           # Static images and fonts
└── styles/           # Global CSS, theme tokens, AMOLED/light theme
```

---

## Android (Capacitor)

```bash
# After a production build, sync assets to the Android project
npm run cap:sync

# Then open the android/ directory in Android Studio and run on device
```

Capacitor plugins in use: `@capacitor/app`, `@capacitor/browser`, `@capacitor/filesystem`, `@capacitor/geolocation`, `@capacitor/haptics`, `@capacitor/push-notifications`, `@capacitor/status-bar`, `@capacitor/screen-orientation`, `@capacitor-community/screen-brightness`, `@capgo/capacitor-native-biometric`, `capacitor-video-player`, plus a custom `AppUpdate` plugin (in-app APK self-update).

### Android appearance and privacy

- Normal screens show the status and navigation bars. `NativeAppearance` paints the inset surface,
  including on Android 15 where status-bar colors are no longer honored. Icon brightness is chosen
  from the surface color, not only the app's global theme.
- Cinema uses its neutral background or the current Home artwork color. Leaving Cinema restores
  the destination's theme. Only player routes use immersive mode.
- Insets are applied once by the native window, including display cutouts and the keyboard.
  Do not add a second native status-bar spacer to individual web screens.
- App privacy locking and biometric account sign-in are separate settings. New installations and
  guests must not be forced through the privacy lock. Privacy preferences are stored natively and
  excluded from backup with the rest of the app data.
- App-owned permission explanations and recovery dialogs use the shared `SheetDialog` pattern.
  Android permission, biometric and special-access settings screens remain system-owned.
- After sign-in, optional setup walks through missing notification, approximate weather location,
  background battery use and fingerprint/face sign-in choices. Existing users see this updated
  setup once. Skipping completes setup without granting access or prompting again on each launch.
  Profile's Permissions and sign-in sheet rechecks the real grants on open and resume, including
  permissions revoked in phone settings. Privacy lock remains separate and off by default.
- Android header surface changes do not fade: native bar updates are sent from layout effects
  so the header and inset do not spend a CSS transition displaying different colors. Content stays
  below the status bar; immersive playback behavior is unchanged.
- Device check-ins retain a random installation ID for push routing and additionally send a
  SHA-256 app-scoped Android device key. The server attaches it to the current tracker row and
  reuses that row after clear-data/reinstall, updating the current installation ID and preserving
  first-seen time. Deploy the backend migration before the new APK. Old APKs still work without
  the key, but remain installation-based. Already orphaned entries cannot safely be matched by
  phone model and are not deleted. An installation-only row can be consolidated when a later
  check-in supplies the exact key of an already known device. Factory reset, Android user/profile or signing-key changes
  can change the key; it is not an authentication credential.

Native Java changes require a newly built APK. A web-only live update cannot register a new
Capacitor plugin or update manifest permissions.

### Android downloads and permission settings

- Transfers belong to the native service rather than the Activity or WebView. Home and normal
  navigation do not cancel the queue. Notification actions can pause, resume or cancel transfers.
- aria2 writes into app-private staging. Completed files publish transactionally into
  `Downloads/Db-world` using MediaStore on Android 10 and newer, without all-files access.
  Older Android versions request legacy storage permission when needed.
- Staging and publication can temporarily need twice the final file size. Free-space failures are
  reported and retry preserves eligible partial transfers. SHA-256 verification is available when
  the download request supplies a checksum; downloads without one are not labeled verified.
- Notifications are optional. Profile and Downloads expose permission/reliability bottom sheets,
  including notification channels, approximate weather location, battery settings and privacy lock.
- Manual pauses stay paused. Interrupted transfers can recover through the sticky service or a
  constrained JobScheduler job after reboot/package update. Recovery is delayed and OS-dependent;
  force-stop requires reopening the app. No data-sync foreground service is started directly at boot.
- Wi-Fi-only uses unmetered networking. Battery saver or an unplugged battery at or below 15 percent
  pauses transfers. Foreground transfers and recovery jobs also respect execution time limits.
- Existing completed public files remain available when accessible. Incomplete legacy public-path
  transfers show an explanatory failure and can retry using private staging. Old public partials
  are not automatically moved or deleted.

### Device release checks

Release blocker from ADB testing (2026-12-09, Samsung SM-S721B, Android 17): starting a controlled
download twice stopped the foreground service before any network request, leaving the queue
paused with "Download service interrupted. Recovery is scheduled." Background continuation and
reboot recovery are not verified. Do not release until startup is fixed and these checks pass.
Fresh-install privacy-off behavior and direct MediaStore document publication passed on that device.

Unit tests and compilation cannot certify Android lifecycle behavior. Before release, exercise
these scenarios on Android 11 through 15, with both gesture and three-button navigation:

| Area | Scenarios and expected result |
| --- | --- |
| First launch | Fresh install, clear data and reinstall: no forced device-owner prompt; permission dismissal is respected |
| Privacy | Enable lock, cancel a scan, lock out, sign out, switch accounts, then test each background timeout |
| Permissions | Deny notifications, permanently deny location, grant approximate location only, change settings and return |
| Storage | Save to `Downloads/Db-world`, exhaust space during transfer/publication, retry, and open the resulting content URI |
| Transfers | Home, screen off, recent-app removal, network changes, battery saver, process death and reboot |
| Restrictions | Android force-stop must not be represented as recoverable until the user opens the app again |
| Navigation | Cold notification/deep-link entry, Back with an open sheet, root Back, and return from playback/PiP |
| Appearance | Light/dark themes, admin theme, Cinema artwork changes, cutouts, rotation, keyboard and fullscreen restoration |

---

## Linting and Tests

```bash
npm run lint    # ESLint
npm run test    # Vitest
```
