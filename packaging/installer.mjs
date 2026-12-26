import {readdirSync,writeFileSync,statSync} from 'node:fs'
import {resolve,relative,join} from 'node:path'
import {createHash} from 'node:crypto'
const [root,version,output]=process.argv.slice(2)
if(!/^\d+\.\d+\.\d+$/.test(version)) throw Error('Invalid package version')
const escape=s=>s.replaceAll('&','&amp;').replaceAll('"','&quot;').replaceAll('<','&lt;')
const digest=s=>createHash('sha256').update('ClickSweep.Windows.x64/'+s).digest('hex').slice(0,32)
function walk(path){
 return readdirSync(path).map(name=>{
   const file=join(path,name), rel=relative(root,file), id=digest(rel)
   if(statSync(file).isDirectory()) return '<Directory Id="D'+id+'" Name="'+escape(name)+'">\n'+walk(file)+'</Directory>\n'
   const guid=id.replace(/(.{8})(.{4})(.{4})(.{4})(.{12})/,'$1-$2-$3-$4-$5')
   const key=rel==='ClickSweep.exe'?'Dashboard':rel==='Start-Terminal.cmd'?'Terminal':'F'+id
   return '<Component Id="C'+id+'" Guid="'+guid+'"><File Id="'+key+'" KeyPath="yes" Source="'+escape(resolve(file))+'"/></Component>\n'
 }).join('')
}
const xml=`<Wix xmlns="http://wixtoolset.org/schemas/v4/wxs">
<Package Name="ClickSweep" Manufacturer="ClickSweep" Version="${version}" UpgradeCode="E7271407-26BF-4B52-AD73-018F13B2348A" Scope="perUser" Language="1033" InstallerVersion="500">
 <MajorUpgrade DowngradeErrorMessage="A newer version of ClickSweep is installed." Schedule="afterInstallInitialize"/>
 <MediaTemplate EmbedCab="yes" CompressionLevel="medium"/>
 <Icon Id="App.ico" SourceFile="desktop\\ClickSweep.ico"/>
 <Property Id="ARPPRODUCTICON" Value="App.ico"/>
 <Property Id="ARPNOMODIFY" Value="1"/>
 <StandardDirectory Id="LocalAppDataFolder">
  <Directory Id="ProductFolder" Name="ClickSweep">
   <Directory Id="INSTALLFOLDER" Name="App">
    ${walk(root)}
   </Directory>
  </Directory>
 </StandardDirectory>
 <StandardDirectory Id="DesktopFolder">
  <Component Id="DesktopLink" Guid="B9A8F425-F019-40C6-9B04-B0C4C5C13F00">
   <Shortcut Id="DesktopLaunch" Name="ClickSweep" Target="[#Dashboard]" WorkingDirectory="INSTALLFOLDER" Icon="App.ico"/>
   <RegistryValue Root="HKCU" Key="Software\\ClickSweep" Name="DesktopLink" Type="integer" Value="1" KeyPath="yes"/>
  </Component>
 </StandardDirectory>
 <StandardDirectory Id="ProgramMenuFolder">
  <Directory Id="MenuFolder" Name="ClickSweep">
   <Component Id="MenuLinks" Guid="788F469F-3CAB-4F42-B2DC-D07822AC9069">
    <Shortcut Id="AppLaunch" Name="ClickSweep" Target="[#Dashboard]" WorkingDirectory="INSTALLFOLDER" Icon="App.ico"/>
    <Shortcut Id="TerminalLaunch" Name="ClickSweep Terminal" Target="[#Terminal]" WorkingDirectory="INSTALLFOLDER" Icon="App.ico"/>
    <RemoveFolder Id="MenuCleanup" On="uninstall"/>
    <RegistryValue Root="HKCU" Key="Software\\ClickSweep" Name="InstalledVersion" Type="string" Value="[ProductVersion]" KeyPath="yes"/>
   </Component>
  </Directory>
 </StandardDirectory>
 <Feature Id="Main" Title="ClickSweep" Level="1"><ComponentGroupRef Id="Files"/></Feature>
</Package>
<Fragment><ComponentGroup Id="Files">
${/* component refs filled below */''}
</ComponentGroup></Fragment>
</Wix>`
const refs=[...xml.matchAll(/<Component Id="([^"]+)"/g)].map(m=>'<ComponentRef Id="'+m[1]+'"/>').join('\n')
writeFileSync(output,xml.replace('</ComponentGroup>',refs+'</ComponentGroup>'))
