@echo off
setlocal
pushd "%~dp0" || exit /b 1
if exist "%~dp0runtime\node.exe" set "PATH=%~dp0runtime;%PATH%"
where node.exe >nul 2>&1
if errorlevel 1 goto missing
node.exe -e "const [m,n]=process.versions.node.split('.').map(Number);process.exit(m>22 || (m===22 && n>=12) ? 0 : 1)"
if errorlevel 1 goto missing
node.exe verify-windows.mjs
set "rc=%errorlevel%"
goto done
:missing
echo Install Node.js 22.12 or newer, then run this verifier again.
set "rc=1"
:done
popd
echo.
pause
exit /b %rc%
