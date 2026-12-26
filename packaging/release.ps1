param([string]$Version,[switch]$SkipBuild,[switch]$BuildOnly)
$ErrorActionPreference='Stop'
Push-Location (Join-Path $PSScriptRoot '..')
try{
 $meta=Get-Content -Raw package.json|ConvertFrom-Json
 if(!$Version){$Version=$meta.version}
 if($Version -ne $meta.version){throw 'Package and installer versions must match'}
 if($Version -notmatch '^\d+\.\d+\.\d+$'){throw 'Invalid version'}
 New-Item -ItemType Directory -Force .build,release | Out-Null
 function Get-VerifiedFile($path,$url,$expected){
   if(!(Test-Path $path)){curl.exe --fail --location --silent --show-error $url -o $path}
   if((Get-FileHash -LiteralPath $path).Hash -ne $expected){throw "Unexpected file hash for $path"}
 }
 Get-VerifiedFile '.build\wix.zip' 'https://api.nuget.org/v3-flatcontainer/wixtoolset.sdk/5.0.2/wixtoolset.sdk.5.0.2.nupkg' 'E0F1F6003BABB38772E5791B0F41705DD324C74DCED9DA5F6E67D20A411867D8'
 Get-VerifiedFile '.build\node-LICENSE.txt' 'https://raw.githubusercontent.com/nodejs/node/v24.22.3/LICENSE' '5888DBB9A1D2B18F2C3E6C5F6AF1B39DE658372B402A0577B002777F14C62ACE'
 $node=(Get-Command node.exe).Source
 if((Get-FileHash $node).Hash -ne '86FC4785327DB5F5C7558DC6156C543B433C313E813A222E088086222AB4AFA6'){throw 'Packaging requires the pinned Node.js 24.22.3 x64 binary.'}
 $wix='.\.build\wix\tools\net472\x64\wix.exe'
 if(!(Test-Path $wix)){Expand-Archive .build\wix.zip .build\wix}
 if(!$SkipBuild){
   npm.cmd run build
   if($LASTEXITCODE){throw 'TypeScript build failed'}
   .\desktop\build.cmd
   if($LASTEXITCODE){throw 'Dashboard build failed'}
 }
 if((Get-Item ClickSweep.exe).VersionInfo.FileVersion -ne "$Version.0" -or (node dist/cli.js --version) -ne $Version){throw 'Application version mismatch'}
 # Shorten Playwright's nested paths on Windows PowerShell.
 $stage=Join-Path ([IO.Path]::GetTempPath()) ("cs-"+[guid]::NewGuid().ToString('N').Substring(0,12))
 New-Item -ItemType Directory -Path $stage,"$stage\runtime","$stage\node_modules" | Out-Null
 Copy-Item $node "$stage\runtime\node.exe"
 Copy-Item .build\node-LICENSE.txt "$stage\runtime\LICENSE.txt"
 Copy-Item node_modules/playwright,node_modules/playwright-core "$stage\node_modules" -Recurse
 Copy-Item dist,ui,examples,tests,docs $stage -Recurse
 node packaging/samples.mjs "$stage\sample-reports"
 if($LASTEXITCODE){throw 'Demo reports could not be generated'}
 Copy-Item ClickSweep.exe,LICENSE,README.md,package.json,terminal.mjs,Start-Terminal.cmd,Start-ClickSweep.cmd,verify-windows.mjs,Verify-Windows.cmd,Install-Browsers.cmd,WINDOWS.md,CI.md,CHANGELOG.md,CONTRIBUTING.md,VERIFICATION.md,RELEASING.md,ROADMAP.md $stage
 $msi="release\ClickSweep-$Version-x64.msi"
 node packaging/installer.mjs $stage $Version .build\installer.wxs
 if($LASTEXITCODE){throw 'Installer generation failed'}
 & $wix build -arch x64 -intermediateFolder .build\obj -pdbtype none -o $msi .build\installer.wxs
 if($LASTEXITCODE){throw 'MSI build failed'}
 $checksum=(Get-FileHash $msi).Hash
 "$checksum  ClickSweep-$Version-x64.msi" | Set-Content release\SHA256SUMS.txt -Encoding ascii
 if(!$BuildOnly){.\packaging\sign.ps1 -Msi $msi -Version $Version}
 Get-FileHash $msi | Format-List
} finally {Pop-Location}
