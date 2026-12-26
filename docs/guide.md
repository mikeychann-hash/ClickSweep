# Using ClickSweep

Start with the [setup instructions](../README.md#run-from-source). Run the commands below from the project folder. For the installed Windows version, see [how to use the bundled runtime](../WINDOWS.md).

## Pick a browser and a size

ClickSweep starts with Chromium. If you also want Firefox and WebKit, install them once, then try all three browsers on the demo.

```sh
npx playwright install firefox webkit
node dist/cli.js demo --browser all --widths 807,812,817
```

Expect exit code 1 on the first run. At 812 px, the help widget covers **Place order**. Run the same command with `--fixed` to see all three widths pass. If a browser can’t start, the others still run.

Use **Presets** on the desktop, **P** in the terminal, or `--preset phone` on the command line. Presets set the viewport in CSS pixels. The browser keeps its usual touch settings, device pixel ratio and user agent.

| Preset | Width × height |
| --- | --- |
| `compact` | 360 × 800 |
| `phone` | 390 × 844 |
| `tablet` | 768 × 1024 |
| `landscape` | 1024 × 768 |
| `laptop` | 1366 × 768 |

For custom sizes, leave off `--preset` and use `--widths` or `--range` with an optional `--height`. **Dark theme** changes the dashboard. **Test page in dark mode** changes the color scheme requested from the site.

## Record a workflow

```sh
node dist/cli.js record ./examples/checkout.html --out review.json
node dist/cli.js ./examples/checkout.html --flow review.json --range 807:817
```

In the Chromium window, press **Start**, click **Review order**, then press **Finish**. Move the toolbar if it’s in the way. **Undo** removes the last recorded step but leaves the page as it is. Closing the window discards an unfinished recording.

Review the JSON before running the second command. It should look like this.

```json
{
  "name": "Review order",
  "steps": [
    {"click": "#review"},
    {"waitFor": "#place-order"}
  ]
}
```

The last step waits for the order button without placing an order. Other steps include `{"fill":"#name","value":"Demo"}`, `{"check":"#terms"}` and `{"press":"#query","key":"Enter"}`. If a step fails, the scanner stops that workflow at the current width and tries to capture the page.

Keep recordings to 20 steps in one tab. The recorder supports common clicks, checkboxes, selected keys and local navigation. File pickers, select menus, frames, shadow roots, the address bar and new tabs are outside its scope. Text recording is off by default. If you turn it on, use disposable values. The filters can miss sensitive fields. Pick a new filename for each recording.

## Explore a page

```sh
node dist/cli.js http://localhost:3000 --explore --widths 390,812,1280 --out reports/interactions
```

ClickSweep looks for tabs, disclosures, local links and controls marked `data-clicksweep-explore`. It tries up to eight actions per engine, starting from the original page each time. Each action gets a report and an `explore-flow.json` file. Set `data-clicksweep-explore="false"` to skip a control.

Exploration skips forms, many transactional actions, external links and links with query strings. Page scripts can still change server data. Use a trusted test app.

## Compare runs

```sh
node dist/cli.js demo --out reports/original
node dist/cli.js demo --fixed --out reports/repaired --compare reports/original --fail-on regression
```

Open the second report. **Split** gives you a draggable divider. **Changes** highlights pixels where any RGB channel changed by more than 32. Animations, rendering differences and JPEG compression can affect that number. Pixel differences alone won’t fail a scan.

ClickSweep normally compares the last complete run with the same target, workflow, engine, height, color scheme, wait time and widths. Use `--compare` to pin a specific run for CI. Selectors identify findings, so renaming a control can appear as one new issue and one resolution. A missing or failed sample can’t confirm a fix.

To retest on save, choose a file or folder on the desktop, or run

```sh
node dist/cli.js ./examples/checkout.html --watch ./examples/checkout.html --widths 812 --out reports/watch
```

Edits made during a scan queue another run. The watcher skips its own output. Press Ctrl+C to stop. Add `--repeat-flow` if you want a custom workflow to run on every save. Restart the watcher after editing the workflow file. Run exploration separately.

## Read and share a report

Select a width in `index.html`. In **After**, the red outline marks the target and the blue outline marks the covering element. Without screenshots, the inspector still shows positions and sizes. The grouped diagnosis uses the first affected width. Check nearby widths before applying a suggested fix.

| File | Use |
| --- | --- |
| `history.html` | Browse completed scans for an output folder. |
| `index.html` | Inspect the page offline. |
| `report.json` | Read measurements and findings without images. |
| `brief.md` | Copy the steps and findings into a bug report. |
| `recheck.test.mjs` | Repeat the check from the project root. |

For a custom recheck, set `CLICKSWEEP_TARGET` and, if needed, `CLICKSWEEP_FLOW` to the original local paths. Run `node --test path/to/recheck.test.mjs`. The generated test fails on warnings and errors. For a demo recheck, set `CLICKSWEEP_FIXED=1` to try the corrected page.

Choose **Export** or press **E** for the most recent browser report. Open a different run from history first to export it instead. PDF printing needs Chromium, Edge or Chrome. Both formats omit screenshots and workflow steps. Choose new filenames.

```sh
node dist/export.js reports/original pdf checkout.pdf
node dist/export.js reports/original csv checkout.csv
```

## Save your settings

Choose **Projects** or press **J** to save and reopen a JSON project. It records paths and settings. Keep the workflow file with your project and launch from the same folder when using relative paths. Remove query strings and fragments before saving URLs. Opening a project won’t start a scan. Use the desktop app for projects with exploration or file watching.

## What ClickSweep checks

| Rule | Level | What triggers it |
| --- | --- | --- |
| Blocked control | Error | Every sampled point in the visible part of an interactive control hits an unrelated element. |
| Broken image | Error | A completed image has no usable pixels. |
| Horizontal overflow | Warning | Content extends beyond the viewport and the page scrolls horizontally. |
| Clipped text | Warning | Text extends past a clipping container. Intentional ellipsis and line clamps are skipped. |
| Missing accessible name | Warning | A control appears to have no readable name. This is a heuristic. |
| Missing fragment | Warning | A local fragment link has no matching target in the document. |
| Low contrast | Warning | Visible text on a supported background falls below the AA threshold of 4.5 to 1, or 3 to 1 for large text. |
| Missing image alternative | Warning | An informative image lacks an alternative or accessible name. Explicit decorative images are skipped. |

ClickSweep lists up to 100 findings per width, with errors first. Mark a subtree with `data-clicksweep-ignore` to skip intentional exceptions.

| Exit code | Meaning |
| --- | --- |
| 0 | The scan finished below the chosen threshold. |
| 1 | At least one finding reached the threshold. |
| 2 | Invalid input, a failed or incomplete scan, or an unverified regression comparison. |

A clear report covers only the tested states of the top-level page. ClickSweep samples visible points. It can miss problems in frames and shadow trees. Contrast checks work best with solid backgrounds. Review gradients and images by hand. These checks alone can’t establish accessibility compliance.

## Privacy

Local pages run real scripts. The scanner can block resources outside the local folder or origin, but this is not a network sandbox. Serve assets locally and use disposable data.

Screenshots mask password fields, workflow fill targets and elements marked `data-clicksweep-private` where possible. A value repeated elsewhere may still be visible. Use `--no-shots` when that matters. Check file names, selectors, URL paths and screenshots before sharing. Later comparisons can contain copies of earlier screenshots.

## Command reference

| Setting | Behavior |
| --- | --- |
| Target | Local HTML path or HTTP(S) URL on localhost, 127.0.0.1 or [::1]. Use a local test server for modules, linked CSS and routes. |
| `--browser` | `chromium` by default. Also accepts `firefox`, `webkit` or `all`. |
| `--no-shots` | Do not capture or embed screenshots in this scan, including prior images. |
| `--explore` | Check up to eight local interactions, each in a fresh context. |
| `--watch` | Rescan after changes to a file or directory. |
| `--compare` | Path to a previous scan directory for a fixed baseline. |
| `--widths` | Comma-separated CSS pixels, 240 to 2560. Defaults to 390, 768, 812, 1024 and 1440 on custom pages. |
| `--range` | Inclusive start:end or start:end:step. Both endpoints are included. Combine with a width list for extra samples. |
| `--discover` | Reads available CSS media queries after the first workflow. Adds widths near breakpoints and fills short intervals of up to 12 px. A run uses at most 80 widths. |
| `--height` | Height in CSS pixels, default 840. |
| `--dark` | Request the dark color scheme. For comparison, also run without this flag. |
| `--flow` | JSON workflow to apply once per width. |
| `--wait`, `--timeout` | Settle time after the workflow, default 100 ms. Per-action and navigation timeout, default 5000 ms. |
| `--out` | Report directory. Previous reports are preserved in place. A repeated run creates a new subdirectory. |
| `--fail-on` | Choose `error` (default), `warning` (includes errors), `regression` (new findings at matching widths), or `never`. Incomplete runs always exit 2. |

Discovery reads accessible CSS queries after the first workflow and estimates em and rem at 16 px. If you suspect a narrow break, confirm it with a one-pixel range. Use `node dist/cli.js --help` for the full list.
