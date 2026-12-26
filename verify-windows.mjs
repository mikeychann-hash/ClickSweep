// The downloadable ZIP includes the runtime. This check never installs packages.
import { spawnSync } from 'node:child_process'
import { cpSync, existsSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

const root=dirname(fileURLToPath(import.meta.url))
const date=new Date().toISOString()
const native=process.platform==='win32'
const lines=['ClickSweep verification',date,'Platform '+process.platform+' | '+process.arch+' | Node '+process.versions.node]
let failed=0, partial=!native, passed=0, pending=0, work
const note=line=>{lines.push(line);console.log(line)}
function result(label,ok,details='') {
  if(ok===null) pending++
  else if(ok) passed++
  else failed++
  note((ok===null?'UNVERIFIED':ok?'PASS':'FAIL')+'   '+label+(details?' | '+details:''))
}
// Never include arbitrary child output, paths, usernames or stack traces in the report.
function run(args,timeout=180000,cwd=work) {
  const r=spawnSync(process.execPath,args,{cwd,encoding:'utf8',windowsHide:true,timeout,maxBuffer:8*1024*1024})
  return {code:r.status,text:r.stdout??'',reason:r.error?.code==='ETIMEDOUT'?'timeout':r.status===null?'could not finish':'exit '+r.status}
}
function read(file) {return JSON.parse(readFileSync(resolve(work,file),'utf8'))}
function demoResult(dir,engine,expected,broken) {
  try {
    const r=read(join(dir,'report.json'))
    return r.engine===engine && r.samples.length===expected && r.samples.every(s=>!s.error) &&
      (broken?r.status==='issues' && r.issues.length===1 && r.issues[0].rule==='blocked' &&
         r.issues[0].selector==='#place-order' && r.issues[0].blocker==='#help' &&
         r.issues[0].widths.join(',')===(expected===21?'808,809,810,811,812,813,814,815,816':'812')
       :r.status==='clear' && !r.issues.length)
  } catch {return false}
}

// Run this UI check in its own time-bounded process. Only fixture data is used.
async function windowCheck() {
  const {launch,routeLocal}=await import('./dist/browser.js')
  const {attachRecorder}=await import('./dist/record.js')
  const {targetURL}=await import('./dist/options.js')
  const {url}=targetURL(join(root,'examples','checkout.html'))
  const browser=await launch('chromium',true)
  let timer
  try {
    const page=await browser.newPage({viewport:{width:1024,height:800},acceptDownloads:false,serviceWorkers:'block'})
    page.setDefaultTimeout(9000)
    await routeLocal(page.context(),url)
    const session=await attachRecorder(page,url)
    await page.goto(url,{timeout:15000})
    await page.bringToFront()
    await page.waitForFunction(()=>document.visibilityState==='visible')
    const bar=page.locator('[data-clicksweep-recorder]')
    await bar.getByText('Start',{exact:true}).click()
    await bar.getByText('0 / 20 steps',{exact:true}).waitFor()
    await bar.getByText('Move up',{exact:true}).click()
    await page.locator('#review').click()
    await page.locator('#place-order').waitFor()
    await bar.getByText('1 / 20 steps',{exact:true}).waitFor()
    await bar.getByText('Finish',{exact:true}).click()
    const flow=await Promise.race([session.finished,new Promise(ok=>{timer=setTimeout(ok,5000)})])
    if(session.skipped || flow?.steps?.length!==1 || flow.steps[0].click!=='#review') throw new Error()
  } finally {
    clearTimeout(timer)
    await browser.close()
  }
}

async function verify() {
  note('Running local checks. Allow several minutes.')
  result('Native Windows host',native?true:null)
  const [major,minor]=process.versions.node.split('.').map(Number)
  const usable=major>22 || major===22 && minor>=12
  result('Node.js 22.12 or newer',usable)
  if(!usable) return
  if(native) {
    const r=spawnSync('cmd.exe',['/d','/c','Start-ClickSweep.cmd'],{
      cwd:root,input:'Q\r\n\r\n',encoding:'utf8',timeout:30000,windowsHide:true
    })
    result('Windows launcher quit',r.status===0 && /Choose an option/i.test(r.stdout??'') && !/First, look for/i.test(r.stdout))
  } else result('Windows launcher quit',null)

  work=mkdtempSync(join(tmpdir(),'ClickSweep verification '))
  for(const path of ['package.json','dist','ui','examples','tests','node_modules/playwright','node_modules/playwright-core'])
    cpSync(join(root,path),join(work,path),{recursive:true})
  const version=run(['dist/cli.js','--version'],30000)
  const label=version.text.trim()
  const valid=version.code===0 && /^\d+\.\d+\.\d+$/.test(label) && label===read('package.json').version
  result('CLI version',valid,valid?label:version.reason)

  if(native) {
    note('A browser will open and close for the recorder check. Let it run without interacting.')
    const visible=run([fileURLToPath(import.meta.url),'--window-check'],120000)
    result('Visible Chromium recorder',visible.code===0,visible.reason)
  } else result('Visible Windows recorder',null)

  const files=readdirSync(join(work,'tests')).filter(f=>f.endsWith('.test.mjs')).sort().map(f=>join('tests',f))
  if(!files.length) result('Automated suite',false,'missing tests')
  else {
    note('Testing '+files.length+' files from an isolated copy.')
    const suite=run(['--test','--test-reporter=tap','--test-concurrency=1',...files],600000)
    const count=key=>Number(suite.text.match(new RegExp('^# '+key+' (\\d+)','m'))?.[1]??0)
    const total=count('tests'), pass=count('pass'), fail=count('fail'), skipped=count('skipped')
    const failedIds=[...suite.text.matchAll(/^not ok (\d+)\b/gm)].slice(0,20).map(m=>m[1]).join(',')
    if(skipped || count('todo')) partial=true
    result('Automated suite',suite.code===0 && total>0 && !fail && !count('cancelled') &&
      pass+skipped+count('todo')===total && pass>0,
      [total+' tests',pass+' passed',fail+' failed',skipped+' skipped',count('cancelled')+' cancelled',
       count('todo')+' pending',failedIds?'failed test numbers '+failedIds:'',suite.reason].filter(Boolean).join(', '))
  }
  note('Running the original and corrected checkouts.')
  const demoDir=mkdtempSync(join(work,'demo-'))
  const demo=run([join(work,'dist/start.js'),'--demo'],300000,demoDir)
  result('Chromium checkout and correction, 21 widths each',demo.code===0 &&
    demoResult(join(demoDir,'clicksweep-demo'),'chromium',21,true) && demoResult(join(demoDir,'clicksweep-fixed'),'chromium',21,false),demo.reason)

  const playwright=await import('playwright')
  for(const engine of ['firefox','webkit']) {
    if(!existsSync(playwright[engine].executablePath())) {
      result(engine,null,'optional browser not installed')
      continue
    }
    const args=['dist/cli.js','demo','--browser',engine,'--widths','807,812,817']
    const before=run([...args,'--out',engine+'-before'])
    const after=run([...args,'--fixed','--out',engine+'-after'])
    result(engine+' checkout and correction, 3 widths each',before.code===1 && after.code===0 &&
      demoResult(engine+'-before',engine,3,true) && demoResult(engine+'-after',engine,3,false))
  }
}

if(process.argv[2]==='--window-check') {
  if(!native) process.exit(2)
  try {await windowCheck();process.exit(0)} catch {process.exit(1)}
}

try {await verify()}
catch {result('Verification setup or execution',false,'Check extracted files, runtime packages and writable temporary storage.')}
finally {
  if(work) {
    try {rmSync(work,{recursive:true,force:true,maxRetries:4,retryDelay:500})}
    catch {result('Temporary folder cleanup',false)}
  }
}
note('Checks   '+passed+' passed, '+failed+' failed, '+pending+' unverified')
note('Windows core result   '+(failed?'FAILED':partial?'INCOMPLETE':'PASSED'))
process.exitCode=failed?1:partial?2:0
const name='ClickSweep-Windows-'+date.replace(/[:.]/g,'-')+'.txt'
try {
  writeFileSync(join(root,name),lines.join('\r\n')+'\r\n',{flag:'wx',mode:0o600})
  console.log('Saved '+name)
} catch {
  console.error('Could not save the report. Use a writable project folder.')
  process.exitCode=1
}
