param([string]$Msi,[string]$Version)
$ErrorActionPreference='Stop'
# Private signing material remains in the Windows account's key store.
$parameters=[Security.Cryptography.CspParameters]::new(24)
$parameters.KeyContainerName='ClickSweep Release Signing v1'
$parameters.Flags=[Security.Cryptography.CspProviderFlags]::UseNonExportableKey
$rsa=[Security.Cryptography.RSACryptoServiceProvider]::new(3072,$parameters)
try {
 $public=Join-Path $PSScriptRoot '..\desktop\ReleaseKey.xml'
 $key=$rsa.ToXmlString($false)
 if(Test-Path $public) {
  if([IO.File]::ReadAllText((Resolve-Path $public)).Trim() -cne $key){throw 'Wrong signing account for this update channel.'}
 }else{[IO.File]::WriteAllText($public,$key)}
 if($Msi){
  $file=Get-Item -LiteralPath $Msi
  $payload=[Text.Encoding]::UTF8.GetBytes((@{product='ClickSweep-x64';version=$Version;sha256=(Get-FileHash $file.FullName).Hash;size=$file.Length} | ConvertTo-Json -Compress))
  $sig=$rsa.SignData($payload,'SHA256')
  $manifest=@{payload=[Convert]::ToBase64String($payload);signature=[Convert]::ToBase64String($sig)}|ConvertTo-Json
  [IO.File]::WriteAllText((Join-Path $file.DirectoryName 'latest.json'),$manifest)
 }
} finally {$rsa.Dispose()}
