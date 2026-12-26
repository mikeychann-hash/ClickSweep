# Building a Windows release

## Test an installer

Use Windows x64, Windows PowerShell and the official Node.js 24.22.3 x64 build. The packaging script checks the runtime and build tools against their expected hashes. It needs Chromium, Edge or Chrome to generate the checkout samples.

```powershell
npm ci
node node_modules/playwright/cli.js install chromium firefox webkit
npm test
.\desktop\test.cmd
.\packaging\release.ps1 -BuildOnly
.\packaging\test-github.ps1
.\packaging\test-lock.ps1
```

The [Windows workflow](.github/workflows/windows.yml) also builds an MSI and a checksum when you push a version tag or run it manually. The workflow has read-only access to the repository.

## Prepare an update

1. Check that the tag matches the version in the package, lockfile, CLI, report writer and desktop assembly. Make sure the history reader still accepts older reports.
2. From a clean checkout of the release commit, run `.\packaging\release.ps1` on the Windows account that holds the release key. Run `.\packaging\test-updates.ps1 -Feed release` to verify the result.
3. Test the installer in a separate Windows profile. Launch both shortcuts, run the recorder and check that an upgrade keeps existing reports.
4. Review the browser and Windows jobs. Attach the versioned MSI, `latest.json` and `SHA256SUMS.txt` from the **same build** to the GitHub release draft. A new build changes the digest even if the version stays the same.

Only the public verification key belongs in the repository. Keep the private key in the Windows key store. If you lose access to the original key, users will need to install a new build manually before they can receive updates signed by a replacement key.

## Publish and check

Mark the stable release as latest. Download the manifest and MSI through the repository’s latest-release links and verify the pair again. On a test installation, enter the public repository URL in **Updates**. Check that the previous version offers an upgrade and the current version stays put.

The update signature verifies the installer inside ClickSweep. The MSI itself has no public Windows publisher certificate.
