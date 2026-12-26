# Changelog

## Unreleased

- The recorder now checks that commands include a token for the current session. Saving typed text still requires a separate opt-in.
- The Windows updater checks the installer again under a read lock before handing it to Windows Installer.
- Scan history pages now restrict what the browser can load.
- GitHub workflows use specific action commits. Dependabot checks for updates weekly.

## 0.5.1

- You can paste a public GitHub repository URL into **Updates**. The dashboard follows GitHub’s download links and checks the signature and file hash before installing an update.
- The Windows workflow builds an MSI and checksum for version tags and manual runs.
- The README now walks through a checkout that fails at 812 px. The [guide](docs/guide.md) covers recording, comparisons and exports.
- Report summaries explain what happened and how to reproduce it. The installer builds sample reports from the checkout example.

If you use 0.5.0, install this version manually once to enable updates from GitHub.

## 0.5.0

The Windows installer added Start menu shortcuts and a bundled Node.js runtime. The desktop and terminal gained saved projects, viewport presets, suggested fixes and PDF and CSV exports. The report inspector can show both the blocked control and the element covering it.

## 0.2.0

Added workflow recording, local interaction checks, cross-browser scans, screenshot comparisons, scan history and retesting on save.
