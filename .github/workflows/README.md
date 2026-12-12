# GitHub Actions workflows

| Workflow | Purpose |
|----------|---------|
| [ci.yml](ci.yml) | Frontend lint, release-order checks and backend compilation on pull requests, pushes to `main` or manual runs |
| [build.yml](build.yml) | Manually build a backend WAR, web bundle or debug APK as run artifacts; never deploys or publishes |
| [deploy.yml](deploy.yml) | Manually deploy the backend container to the Pi and the frontend to Cloudflare, sign the Android live bundle, and publish the signed APK release |
| [backend-image.yml](backend-image.yml) | Check or build the arm64 backend image; reused by Deploy & Release to publish to GHCR |
| [infra-images.yml](infra-images.yml) | Infrastructure container image builds |
| [sonar.yml](sonar.yml) | Sonar analysis |

See [Releasing and deploying DB World](../../docs/RELEASING.md) for inputs, defaults, the Android
update flow, rollback and setup.

## Deploy & Release in short

- Tick backend, frontend and Android in any combination. All other inputs are optional: the version
  auto-bumps, the versionCode and live-update revision are automatic, and a blank changelog is
  generated from commits since the last release.
- `ref` resolves to one commit used by every job. The web bundle is built once and shared by the
  Cloudflare deployment, the signed live bundle and the APK.
- `frontend-build` computes the native fingerprint (`scripts/ci/native-fingerprint.cjs`). The signed
  live-bundle manifest and the APK config carry the same value, so a bundle installs only on a
  matching APK.
- Frontend deployment waits for a selected backend deployment. The Android publish job waits for the
  APK and every selected deployment; only it has `contents: write`.
- The Android CDN job writes the versioned APK and the same `version.json` atomically, then the
  GitHub Release archives those exact files.
- The live-update key and signing jobs never check out repository code.

## Local release-order check

After installing frontend dependencies:

```bash
node scripts/ci/check-release-workflow.cjs
```

It checks the job graph, component selections, failures, cancellation, source pinning, the shared web
bundle, the native fingerprint wiring and publish permissions. CI runs the same check.
