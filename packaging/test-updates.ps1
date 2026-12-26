param([Parameter(Mandatory=$true)][string]$Feed)
$ErrorActionPreference='Stop'
$root=Split-Path $PSScriptRoot -Parent
[void][Reflection.Assembly]::LoadFrom((Join-Path $root 'ClickSweep.exe'))
$base=Join-Path $root ('.build\update-test-'+[Guid]::NewGuid())
$cache=Join-Path $base 'cache'
$mock=Join-Path $base 'mock'
New-Item -ItemType Directory -Path $mock -Force | Out-Null
$source=(Resolve-Path $Feed).Path
$path=$null
$r=[Releases]::Stage($source,[version]'0.4.98',$cache,[ref]$path)
if(!$r -or ![Releases]::Matches($path,$r)){throw 'Expected verified download'}
Write-Output "Accepted signed version $($r.version)"
foreach($installed in @([version]$r.version,[version]'100.0.0')){
 if([Releases]::Stage($source,$installed,$cache,[ref]$path)){throw 'Unexpected downgrade or same version'}
}
Write-Output 'Skipped current and older releases'
$manifest=Join-Path $source latest.json
$bad=Get-Content $manifest -Raw | ConvertFrom-Json
$bad.payload=[Convert]::ToBase64String([Text.Encoding]::UTF8.GetBytes('{"version":"100.0.1"}'))
$target=Join-Path $mock latest.json
[IO.File]::WriteAllText($target,($bad|ConvertTo-Json))
function Test-Rejected($why) {
 $path=$null
 try {[void][Releases]::Stage($mock,[version]'0.4.98',(Join-Path $base 'empty'),[ref]$path)}
 catch {
   if($_.Exception.GetBaseException().Message -like "*$why*"){Write-Output "Rejected $why";return}
   throw
 }
 throw 'Accepted invalid release'
}
Test-Rejected 'signature'
Copy-Item $manifest $target -Force
[IO.File]::WriteAllText((Join-Path $mock "ClickSweep-$($r.version)-x64.msi"),'modified')
Test-Rejected 'verification failed'
