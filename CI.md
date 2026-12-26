# Run ClickSweep on pull requests

Keep the `.github` folder when you copy the source. [The workflow](.github/workflows/clicksweep.yml) runs on pushes and pull requests. You can also start it from the Actions tab.

Each browser runs in a separate Ubuntu job. The jobs install Node.js 24 and the dependencies from the lockfile, then run `npm test`. Each job also installs Chromium to check PDF exports.

The [scan action](.github/actions/scan/action.yml) opens the checkout before anyone clicks **Review order**. That page should pass. To see how a failure looks, add `flow: examples/checkout.json` to the scan step’s `with` block. The test should catch the blocked button at 812 px. Remove the line when you’re done.

## Test your own app

For a single HTML file, change `target` to its path in the repository. If your app needs a server, replace the checkout scan step with the example below. It assumes your build writes to `site/dist`.

```yaml
      - name: Build and start the disposable test site
        shell: bash
        run: |
          npm --prefix site ci
          npm --prefix site run build
          python3 -m http.server 4173 --bind 127.0.0.1 --directory site/dist >/dev/null 2>&1 &
          server=$!
          for attempt in {1..30}; do
            kill -0 "$server" || exit 1
            if curl -fs --max-time 2 http://127.0.0.1:4173/ >/dev/null; then exit 0; fi
            sleep 1
          done
          exit 1
      - name: Check the local site
        id: scan
        uses: ./.github/actions/scan
        with:
          target: http://127.0.0.1:4173/
          browser: ${{ matrix.browser }}
          widths: '390,768,812,1024,1440'
          fail-on: warning
```

If ClickSweep lives under `tools/clicksweep` in another repository, set `uses` to `./tools/clicksweep/.github/actions/scan`. Install dependencies, build ClickSweep and install the browsers in that folder first. The target and workflow paths are relative to the repository root.

## Read a failure

Exit code 1 means a finding reached the threshold. Exit code 2 means the scan couldn’t finish. The default threshold is `error`. Use `warning` to include warnings or `never` to keep findings informational. An incomplete scan still fails the job.

When a report exists, the workflow uploads `index.html` and `report.json` for seven days, even on a failed scan. Download the artifact, extract it and open the HTML locally.

The action disables screenshots, but the report can still contain selectors, file names and page details. Use test data and remove the upload step if those details should stay private.
