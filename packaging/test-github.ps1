$ErrorActionPreference='Stop'
$root=Split-Path $PSScriptRoot -Parent
[void][Reflection.Assembly]::LoadFrom((Join-Path $root 'ClickSweep.exe'))
$repo='https://github.com/example/ClickSweep'
foreach($suffix in '','.git','/','/releases','/releases/latest','/releases/latest/download/'){
 $asset=[Releases]::Asset($repo+$suffix,'latest.json')
 if($asset.AbsoluteUri -cne "$repo/releases/latest/download/latest.json"){throw "Bad release path for $suffix"}
}
$tag=[Releases]::Redirect($asset,'/example/ClickSweep/releases/download/v0.5.1/latest.json')
$next=[Releases]::Redirect($tag,'https://release-assets.githubusercontent.com/github-production-release-asset/test?download=1')
if($next.Host -ne 'release-assets.githubusercontent.com'){throw 'Asset redirect failed'}
foreach($url in 'http://github.com/example/bad','https://example.com/file','https://github.com.example.com/file','https://github.com:444/file','https://name@github.com/file'){
 $rejected=$false
 try { [void][Releases]::Redirect($asset,$url) } catch { $rejected=$true }
 if(!$rejected){throw 'Unexpected release redirect accepted'}
}
if([Releases]::Asset('https://downloads.example.org/app','latest.json').AbsoluteUri -ne 'https://downloads.example.org/app/latest.json'){throw 'Direct HTTPS source changed'}
Write-Output 'GitHub repository URLs, asset redirects, rejection cases and direct HTTPS passed.'
