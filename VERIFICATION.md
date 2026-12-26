# How to check a build

The checkout demo gives you a quick way to spot a regression. At 812 px, the help widget should intercept the order button after **Review order**. The same button should work at 807 and 817 px.

## Check the demo

Run `node dist/start.js --demo` after [building from source](README.md#run-from-source). The demo tests 21 widths. It should find the obstruction at nine widths, 808 through 816 px, and none in the corrected version.

In the first report, select 812 px and switch between **Target** and **Covering element**. In the second report, use **Split** to compare the screenshots. Try the same steps with screenshots disabled to check the geometry-only view.

## Check the rest of the app

| Check | Command | What to look for |
| --- | --- | --- |
| Browser tests | `npm test` | Run once per engine using [these instructions](CONTRIBUTING.md#run-the-tests). |
| Screenshot privacy | `node validation/privacy.mjs` | Password, email, workflow and explicitly private fields are masked in all three engines. |
| Windows installation | `Verify-Windows.cmd` | The recorder opens and closes. The summary lists any missing optional engines. |
| Desktop workflow | `desktop\test.cmd` | Settings survive a project reload. Changing the dashboard theme leaves the page setting alone. Saving a watched file starts a new scan. |
| GitHub update links | `packaging\test-github.ps1` | Repository URLs resolve correctly and unexpected redirects are rejected. |
| Installer file lock | `packaging\test-lock.ps1` | A child process keeps the file locked. The updater rejects a changed file. No MSI runs. |

## Latest local checks

All 66 tests passed in the default Chromium run. The recorder and history tests also passed in Firefox and WebKit (seven tests each). The dashboard compiled, and the Windows checks for GitHub links and installer locking passed.

The Firefox and WebKit runs covered only those two areas. To check a release, run the full suite in each browser.

The local routing tests cover URL handling. A live update still needs a published release with its matching installer and signed manifest. See the [release checklist](RELEASING.md).
