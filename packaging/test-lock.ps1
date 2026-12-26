$ErrorActionPreference='Stop'
$root=Split-Path $PSScriptRoot -Parent
[void][Reflection.Assembly]::LoadFrom((Join-Path $root 'ClickSweep.exe'))
$path=[IO.Path]::GetTempFileName()
try {
    [IO.File]::WriteAllText($path,'test')
    $item=New-Object 'Releases+Release'
    $item.size=4
    $item.sha256=(Get-FileHash -LiteralPath $path).Hash
    $file=[Releases]::LockInstaller($path,$item)
    try {
        # A short-lived stand-in for msiexec. No installer is run.
        $start=New-Object Diagnostics.ProcessStartInfo((Join-Path ([Environment]::SystemDirectory) 'ping.exe'),'-n 3 127.0.0.1')
        $start.UseShellExecute=$false
        $start.CreateNoWindow=$true
        $child=[Diagnostics.Process]::Start($start)
    } finally { $file.Dispose() }
    try {
        try {
            [IO.File]::OpenWrite($path).Dispose()
            throw 'The child did not retain the installer lock.'
        } catch [IO.IOException] {
            if(($_.Exception.GetBaseException().HResult -band 65535) -ne 32){throw}
        }
    } finally { $child.WaitForExit(); $child.Dispose() }
    [IO.File]::WriteAllText($path,'edit')
    try {
        [Releases]::LockInstaller($path,$item).Dispose()
        throw 'Accepted mismatched installer content.'
    } catch [IO.InvalidDataException] {}
    Write-Output 'Verified installer lock handoff and hash check.'
} finally { Remove-Item -LiteralPath $path -Force }
