# ClickSweep

[![License MIT](https://img.shields.io/badge/license-MIT-0D7766)](LICENSE)
[![Node.js 22.12 or newer](https://img.shields.io/badge/Node.js-22.12%2B-245780)](CONTRIBUTING.md)
[![Windows x64](https://img.shields.io/badge/Windows-x64-2869a0)](WINDOWS.md)

At 807 and 817 pixels wide, clicking **Place order** works. At 812 pixels, the same click opens the help widget.

ClickSweep replays a workflow on your local site at different window widths. Its report shows exactly where the button stops working and highlights the element that gets the click instead.

![The checkout demo fails at 812 px in Chromium, Firefox and WebKit](docs/images/dashboard.png)

## Try it on Windows

Look for `ClickSweep-0.5.1-x64.msi` under **Releases**. If it isn’t listed, [run from source](#run-from-source). The installer includes Node.js and uses Edge or Chrome. Follow the [Windows guide](WINDOWS.md#install) to check the download before opening it.

1. Open **ClickSweep** and leave the target set to `demo`.
2. Select **Run scan**, then **View report**. At 812 px, switch between **Target** and **Covering element** to see why the click misses.
3. Check **Use corrected checkout** and run the scan again. All three widths should pass.

<details>
<summary>See the report, dark theme and terminal</summary>

![The inspector outlines the help widget over the order button](docs/images/inspector.png)

![The same scan in the dark theme](docs/images/dark.png)

![The terminal shows a row for each browser](docs/images/terminal.png)

</details>

## Run from source

Use Node.js 22.12 or later and npm. From the project folder, run

```sh
npm ci
npm run build
npx playwright install chromium
node dist/start.js --demo
```

This runs both versions of the checkout at 21 widths. The original fails from 808 through 816 px. The corrected version passes all 21. You’ll find the two reports in `clicksweep-demo` and `clicksweep-fixed`.

For the interactive terminal, run `node terminal.mjs`. On Windows, run `desktop\build.cmd` to build `ClickSweep.exe`.

## Check your own page

Start your development server, then use its local address.

```sh
node dist/cli.js http://localhost:3000 --discover
```

If the problem only appears after a few clicks, [record a workflow](docs/guide.md#record-a-workflow). To check a narrow range, use `--range 807:817`. Open the `index.html` path printed after the scan.

**Use test data.** A workflow that submits a form at three widths in two browsers can submit it six times. Closing the browser won’t undo those changes. Screenshots can include private information. Use `--no-shots` to leave them out.

## Where to go next

| I want to… | Guide |
| --- | --- |
| Test a workflow, try a phone layout or compare screenshots | [Using ClickSweep](docs/guide.md) |
| Understand a warning or an exit code | [Checks and limits](docs/guide.md#what-clicksweep-checks) |
| Run a scan on pull requests | [GitHub Actions](CI.md) |
| Report a bug or contribute a fix | [Contributing](CONTRIBUTING.md) |
| Build the installer | [Release guide](RELEASING.md) |

[Changelog](CHANGELOG.md) · [Roadmap](ROADMAP.md) · [Test results](VERIFICATION.md) · [MIT license](LICENSE)
