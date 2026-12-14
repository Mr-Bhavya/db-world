# GitHub Actions workflows

| Workflow | Purpose |
|----------|---------|
| [ci.yml](ci.yml) | Frontend lint, release-order and crawler-routing checks, backend compilation and focused SEO tests on pull requests, pushes to `main` or manual runs |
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
- Frontend builds run Worker routing, source-based public prerender and SEO-check
  tests. Builds generate crawlable game guides, generator guidance and the
  existing legal pages without a browser. After deployment,
  a read-only Googlebot smoke check verifies these pages, public landing pages and a
  sitemap-listed genre per cinema section. A failed check fails the deployment
  job; it does not automatically roll back an already-deployed Worker.
- Deploy backend and frontend together when adding crawler endpoints, including
  the genre renderer. See [SEO crawler rendering](../../docs/seo-crawler-rendering.md)
  for the check command and its limits.

## Local release-order check

After installing frontend dependencies:

```bash
node scripts/ci/check-release-workflow.cjs
```

It checks the job graph, component selections, failures, cancellation, source pinning, the shared web
bundle, the native fingerprint wiring and publish permissions. CI runs the same check.
