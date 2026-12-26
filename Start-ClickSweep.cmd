@echo off
setlocal
pushd "%~dp0"
if exist "%~dp0runtime\node.exe" set "PATH=%~dp0runtime;%PATH%"
where node.exe >nul 2>&1
if errorlevel 1 goto missing
node -e "const [m,n]=process.versions.node.split('.').map(Number); process.exit(m>22 || (m===22 && n>=12) ? 0 : 1)"
if errorlevel 1 goto missing
if not exist "node_modules\playwright\package.json" goto setup
if not exist "dist\start.js" goto setup
node "dist\start.js"
set "rc=%errorlevel%"
goto end
:missing
echo ClickSweep needs Node.js 22.12 or newer. Install Node.js LTS and reopen this file.
set "rc=2"
goto end
:setup
echo For a source checkout, run npm ci and npm run build first.
set "rc=2"
:end
popd
echo.
pause
exit /b %rc%
