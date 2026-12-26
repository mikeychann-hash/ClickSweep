@echo off
setlocal
pushd "%~dp0.."
call desktop\build.cmd || exit /b 1
set "fx=%SystemRoot%\Microsoft.NET\Framework64\v4.0.30319"
"%fx%\csc.exe" /nologo /out:DashboardSmoke.exe /r:ClickSweep.exe /r:"%fx%\WPF\PresentationFramework.dll" /r:"%fx%\WPF\PresentationCore.dll" /r:"%fx%\WPF\WindowsBase.dll" /r:System.Xaml.dll desktop\Smoke.cs || exit /b 1
DashboardSmoke.exe
set "rc=%errorlevel%"
popd
exit /b %rc%
