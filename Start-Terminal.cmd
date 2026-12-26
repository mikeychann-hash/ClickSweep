@echo off
setlocal
pushd "%~dp0" || exit /b 1
if exist "%~dp0runtime\node.exe" set "PATH=%~dp0runtime;%PATH%"
where node.exe >nul 2>&1
if errorlevel 1 (
  echo Install Node.js 22.12 or later to use ClickSweep.
  pause
  exit /b 1
)
node.exe terminal.mjs
set "rc=%errorlevel%"
if not "%rc%"=="0" pause
popd
exit /b %rc%
