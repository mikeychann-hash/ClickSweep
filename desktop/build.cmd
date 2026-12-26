@echo off
setlocal
pushd "%~dp0.."
set "fx=%SystemRoot%\Microsoft.NET\Framework64\v4.0.30319"
"%fx%\csc.exe" /nologo /target:winexe /win32icon:desktop\ClickSweep.ico /resource:desktop\ReleaseKey.xml,ReleaseKey.xml /out:ClickSweep.exe /resource:desktop\Main.xaml,Main.xaml /r:"%fx%\WPF\PresentationFramework.dll" /r:"%fx%\WPF\PresentationCore.dll" /r:"%fx%\WPF\WindowsBase.dll" /r:System.Xaml.dll /r:System.Web.Extensions.dll desktop\Dashboard.cs desktop\Results.cs desktop\Tools.cs desktop\Updates.cs desktop\Version.cs
set "rc=%errorlevel%"
popd
exit /b %rc%
