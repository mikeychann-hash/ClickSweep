# ClickSweep on Windows

## Install

Use Windows 10 or 11 x64 with .NET Framework 4.8 and Edge or Chrome. The MSI includes its own copy of Node.js, so you can leave your system setup alone.

The installer doesn't have a Windows publisher certificate. Before opening it, compare its SHA-256 hash with the one published alongside the download. From the folder where you saved it, run

```powershell
Get-FileHash .\ClickSweep-0.5.1-x64.msi -Algorithm SHA256
```

Run the MSI to install ClickSweep for your account. You’ll find the dashboard on the desktop and in Start. Search Start for **ClickSweep Terminal** if you prefer the keyboard.

## Run a scan

Open the dashboard and select **Run scan**. The demo should flag the order button at 812 px. Select **Use corrected checkout** and run it again to see the change.

To check your own work, replace `demo` with a local address such as `http://localhost:3000` or browse to an HTML file. Use test data, especially when you record clicks or turn on automatic retesting.

| You want to… | Desktop | Terminal |
| --- | --- | --- |
| Change the page | Local URL or HTML file | T |
| Choose a browser | Browser | B |
| Choose a phone or tablet size | Presets | P |
| Record a workflow | Record | C |
| Run a scan | Run scan | R |
| Understand a finding | Cause and suggested fix | I |
| Reopen a report | History | H |
| Export a PDF or CSV | Export | E |
| Save or open a project | Projects | J |

In the terminal, press Enter after each letter.

## Find the app and reports

Paste `%LOCALAPPDATA%\ClickSweep\App` into the File Explorer address bar. The dashboard and terminal keep their reports in `reports\desktop` and `reports\terminal`. If you previously ran ClickSweep from a source folder, your earlier reports are still there.

Run `Install-Browsers.cmd` once if you want Firefox and WebKit. This downloads the versions Playwright expects. Use `Verify-Windows.cmd` to check the installation. It briefly opens a browser to test the recorder.

To run a command with the bundled version of Node.js, open PowerShell and try

```powershell
Set-Location "$env:LOCALAPPDATA\ClickSweep\App"
.\runtime\node.exe dist/cli.js demo --widths 807,812,817
```

## Updates

Automatic updates are off by default. If you're on 0.5.0, install 0.5.1 manually before using a GitHub address.

Open **Updates**, paste the public repository URL and choose **Save and check**. You can also use a trusted local folder or a direct HTTPS directory containing `latest.json` and its matching MSI. Leave out credentials, branch names, query strings and fragments.

The dashboard checks for updates when you open it. When you see **Update ready**, close any other copies of ClickSweep, then close the dashboard. Windows Installer starts automatically. Wait for it to finish before reopening ClickSweep.

**How ClickSweep checks the download:** The dashboard verifies the release manifest with its built-in RSA public key and compares the installer’s size and SHA-256 hash with the signed values. It rejects links and junctions in the cache path. Just before installation, it checks the file again and passes a read lock to Windows Installer. If you download the MSI yourself, [check its hash](#install) before opening it.

To cancel a pending update or turn off checks, clear the address and save. The terminal doesn’t check for updates.

## Uninstall

Close ClickSweep and remove it under **Settings → Apps → Installed apps**. Your reports, project files, Playwright browser downloads and update preferences stay on the computer. Check those folders before sharing the machine with anyone else.
