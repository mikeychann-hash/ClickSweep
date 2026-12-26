@echo off
setlocal
pushd "%~dp0" || exit /b 1
if exist "runtime\node.exe" set "PATH=%CD%\runtime;%PATH%"
set "PLAYWRIGHT_SKIP_BROWSER_GC=1"
node.exe node_modules\playwright\cli.js install firefox webkit
set "rc=%errorlevel%"
popd
pause
exit /b %rc%
