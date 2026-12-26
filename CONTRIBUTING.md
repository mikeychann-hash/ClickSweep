# Contributing to ClickSweep

A good bug report starts with what you clicked, what you expected and what happened instead. Include the browser and the window width. If the same page works at a nearby width, mention that too.

Use a small local example with made-up data. Check screenshots, paths, selectors and form values before posting. Keep private reports and credentials out of issues and pull requests.

## Run the tests

Use Node.js 22.12 or later. In the project folder, run

```sh
npm ci
npx playwright install chromium firefox webkit
npm test
```

On a fresh Linux machine, use `npx playwright install --with-deps chromium firefox webkit`. The suite defaults to Chromium. To try another engine, set `CLICKSWEEP_TEST_ENGINE` to `firefox` or `webkit` before running `npm test`. Keep Chromium installed for PDF checks.

## Where to make a change

| Area | Files | How to check it |
| --- | --- | --- |
| Scanner and CLI | `src/` | Run `npm test` and add a small regression case in `tests/`. |
| Offline reports | `ui/` | Run `node dist/start.js --demo` and compare the two reports. |
| Terminal | `terminal.mjs` | Run `node terminal.mjs` and try the original and corrected checkout. |
| Windows dashboard | `desktop/` | Close the development app and run `desktop\test.cmd` on Windows x64 with all three browsers installed. |
| Updates | `desktop/Updates.cs` | Rebuild with `desktop\build.cmd`, then run `packaging\test-github.ps1` and `packaging\test-lock.ps1` in Windows PowerShell. |

Run `npm run build` after editing TypeScript. Keep compiled output and local settings out of commits.

If you change screenshot capture or masking, run `node validation/privacy.mjs`. To check the local Bootstrap and Swagger UI examples, run `npm ci --ignore-scripts --prefix validation` followed by `node validation/real-apps.mjs`.

## Open a pull request

Explain the change in terms someone else can check. List the tests you ran and anything you couldn’t try. If you changed an exit code, report field or saved project format, describe what happens to existing users.

Contributions use the [MIT license](LICENSE).
