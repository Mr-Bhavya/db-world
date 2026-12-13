# Releasing and deploying DB World

All automation lives in [`.github/workflows/`](../.github/workflows/). There are two manual
workflows:

- **Build** makes artifacts (backend WAR, web bundle, debug APK) and uploads them to the run. It
  never deploys or publishes.
- **Deploy & Release** builds and ships the selected components.

| Component | Where it goes |
|-----------|---------------|
| Backend | arm64 container image pushed to GHCR, then run on the Pi with `dbworld-compose deploy app <tag>` (self-hosted runner) |
| Frontend | Cloudflare Workers static assets (`db-world-frontend/wrangler.jsonc`), plus a signed live-update bundle for the Android app |
| Android | Signed APK and the same `version.json` published at `https://cdn.db-world.in` and archived in GitHub Release `v<version>` |

## Branches

- Feature branches merge into **`development`**.
- `development` is promoted to the protected **`main`** branch by pull request.
- An Enterprise Managed User account cannot open pull requests on a personal repository. Open the
  `development` to `main` pull request from your personal account:
  `https://github.com/Mr-Bhavya/db-world/compare/main...development`.

## Ship a change

1. Merge `development` into `main`.
2. **Actions > Deploy & Release > Run workflow** and tick what to ship. Every other field can stay
   blank:

| Input | Default when blank | When to set it |
|-------|--------------------|----------------|
| `backend` / `frontend` / `android` | frontend only | Tick any combination |
| `ytdlp_latest` | Dockerfile pin | YouTube downloads broke and need the newest yt-dlp |
| `ref` | the branch you launched from | Ship or roll back to a tag, branch or SHA |
| `version` | latest release patch + 1 (`3.1.0` to `3.1.1`) | A minor or major release |
| `min_supported_code` | `0`, so the update stays optional | A release version such as `3.0.54` or its numeric Android `versionCode` |
| `audience` | `all` | `admin` limits the prompt to ADMIN and OWNER users |
| `changelog` | up to 8 commit subjects since the previous `v*` tag | Hand-written release notes |

For the first Android release, or if the latest release cannot be read, provide `version` explicitly.
The workflow fails rather than guessing a version when the GitHub API is unavailable.

Values that are always automatic:

- **versionCode**: minutes since the Unix epoch. Two Android builds started in the same minute
  receive the same code, so allow at least a minute between release runs.
- **Live-update revision**: the workflow run number.
- **Native compatibility**: a fingerprint of the Android project and Capacitor plugin versions
  (see [Android updates](#android-updates)).

Run **Build** first if you want artifacts or a debug APK without shipping anything.

## Release ordering

Deploy & Release resolves `ref` to one commit, and every job builds that commit. The web bundle is
built once; the same `frontend-dist` artifact feeds the Cloudflare deployment, the signed live
bundle and the APK.

- Frontend deployment waits for a selected backend deployment.
- Android publication waits for the APK build and every selected deployment, including production
  environment approvals. A failed, cancelled or unexpectedly skipped prerequisite blocks it.
- Only the publish job has `contents: write`.
- An Android-only run does not redeploy the backend. Select backend and Android together when the
  APK needs a new API.

Check the ordering rules locally after installing frontend dependencies (CI runs the same check):

```bash
node scripts/ci/check-release-workflow.cjs
```

## Android updates

The app has two update paths.

**Live web bundle (no reinstall).** Every frontend deployment signs the web bundle with the Android
release key and publishes it to `https://db-world.in/android-updates/`. The app checks the manifest
at startup and when it returns to the foreground, downloads the bundle in the background and applies
it on the next launch. It never swaps the UI during an active session. If the new bundle fails to
start, the app returns to the web assets packaged in the APK and blocks that bundle.

A bundle is installed only on an APK with the same **native fingerprint**: a SHA-256 of the tracked
Android project files (excluding generated assets and tests), Capacitor configuration and locked
versions of direct Capacitor dependencies. `scripts/ci/native-fingerprint.cjs` computes it once per
run; the signed manifest and APK config both receive the same value. A fingerprint change requires
a matching APK before later web bundles can be installed. This check is conservative, not proof
that a web bundle is compatible: changes to native services or APIs outside these inputs still
require review and device testing. No version range has to be entered by hand.

Existing installs need one normal APK update before they can receive live bundles.

**APK update.** The update prompt asks before downloading. Android's download service continues the
transfer in the background. The app checks the package name, versionCode and signing certificate
and the manifest SHA-256 before opening the installer. Android verifies the APK again during
installation. The user confirms the install and may need to allow the app to install packages.
Updates are required only for installs below `min_supported_code`.

The build creates one `version.json`. It identifies the current version, immutable APK filename,
size and checksum. The release workflow publishes the file to `/app/db_world/releases` and
atomically replaces `https://cdn.db-world.in/version.json`. The identical files are attached to the
GitHub Release for audit and rollback. The backend reads exactly the manifest URL stored in the
DB-backed Admin Settings key **APK release manifest URL** and serves that release through the stable
`/api/app/version` and `/api/app/download` endpoints. Installed apps do not call GitHub or the CDN
manifest directly. `versionCode` is the monotonic comparison key; `versionName` is display only.
Replacing the root `version.json` is therefore what marks the latest release.

**Runtime release operations.** The Android Release Center in the admin panel controls the
delivery policy for an already-published `versionCode`; it does not rewrite or republish the APK.
An admin can restrict that release to admin devices, promote the same APK to everyone, override
the minimum supported version code, or restore the immutable manifest defaults. Pause and
withdrawal are separate for live bundles: pause blocks new acquisition while keeping installed
copies, while withdrawal tells every matching install to reset the active, staged and downloaded
bundle back to the APK frontend on its next application check. Device check-ins report the current
frontend source, staged bundle state and safe install diagnostics, and all admin release mutations
are retained in append-only history.

The bundle-signing jobs never check out repository code and never publish the private key. Anyone who
holds the Android keystore can publish executable app code, so protect the `production` environment
and its secrets.

## Rollback

- **Backend**: run Deploy & Release with `ref` set to the last good tag or SHA, or run
  `sudo dbworld-compose rollback app` on the Pi.
- **Frontend and live bundle**: run Deploy & Release with frontend ticked and `ref` set to the last
  good tag or SHA. This publishes a new signed revision of the old code, so devices accept it. To roll
  back only the website, `npx wrangler rollback` in `db-world-frontend` also works.
- **Android APK**: installed APKs cannot be downgraded. Publish a higher `version` with the fix and
  atomically point CDN `version.json` at the corrected APK. Deleting only the GitHub Release does not
  roll back clients while the Admin Settings manifest URL remains on the CDN.

## Prerequisites

Add these secrets to the `production` environment:

- `FRONTEND_ENV_PRODUCTION`: web environment, including `VITE_FIREBASE_*`
- `CLOUDFLARE_API_TOKEN` (Account > Workers Scripts: Edit) and `CLOUDFLARE_ACCOUNT_ID`
- `GOOGLE_SERVICES_JSON_BASE64`: Android FCM config
- `ANDROID_KEYSTORE_BASE64`, `ANDROID_KEYSTORE_PASSWORD`, `ANDROID_KEY_ALIAS`, `ANDROID_KEY_PASSWORD`.
  Always use the keystore that signed the installed apps, or Android rejects the update.
- Optional GitHub Actions repository variable `APK_CDN_ROOT`; it defaults to
  `/app/db_world/releases`. This is a filesystem path available to the self-hosted runner and cannot
  be stored in the backend database because the release job writes it before it contacts the app.
  The directory must already exist and the runner account must be in the server's service group so
  it can write this `2775` directory. The publication job verifies access but does not attempt to
  change the directory owner or permissions.
- No `APK_MANIFEST_URL` environment variable is needed. Change **Admin Settings → App Updates →
  APK release manifest URL**. The next manifest request observes the change immediately and clears
  the in-memory release cache. Use the GitHub
  `releases/latest/download/version.json` URL there for an explicit rollback.

The CDN nginx vhost serves this directory read-only, with byte-range support, 4 MB/s per connection,
long-lived caching for immutable APK filenames and `no-store` for `/version.json`. APK bytes are
not proxied through Spring, avoiding a backend hop and server memory pressure. After changing the
nginx releases bind mount for the first time, recreate/restart the nginx container once so Docker
attaches the new mount, for example `sudo systemctl restart dbworld-nginx.service`. A normal nginx
reload cannot add a bind mount to an already-running container. The release job reads the published
manifest and APK back through HTTPS and fails rather than reporting success if nginx still returns
404.

The Pi needs a self-hosted runner service whose sudo rule allows exactly
`/usr/local/bin/dbworld-compose deploy app <tag>` (`sudoers.d/dbworld-deploy` in `db-world-config`),
and outbound access to GitHub and GHCR. Add a required reviewer to the `production` environment to
gate every production ship.

## Why CI runs on the pull request and after merge

The pull request run blocks a red change from landing. The run on `main` confirms the merged result is
still green if `main` moved between the check and the merge.

## Jenkins

The Jenkins pipeline in `db-world-config/server_config/Jenkinsfile` overlaps this flow. Use one
production deploy path, not both.
