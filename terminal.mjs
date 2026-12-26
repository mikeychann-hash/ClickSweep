
import { createInterface } from 'node:readline'
import { parseArgs } from 'node:util'
import { resolve, join, dirname } from 'node:path'
import { existsSync } from 'node:fs'
import { spawn } from 'node:child_process'
import { loadProject, saveProject } from './dist/project.js'
import { options, targetURL, presets } from './dist/options.js'
import { engines } from './dist/browser.js'
import { scan, ranges } from './dist/scan.js'
import { history } from './dist/history.js'
import { writeReport } from './dist/output.js'
import { record } from './dist/record.js'

const {values}=parseArgs({options:{out:{type:'string',default:'reports/terminal'}}})
const out=resolve(values.out)
const tty=process.stdout.isTTY && process.env.TERM!=='dumb'
const paint=(code,s)=>tty && process.env.NO_COLOR===undefined?'\x1b['+code+'m'+s+'\x1b[0m':s
const mint=s=>paint('38;2;83;225;192',s), blue=s=>paint('38;2;141;178;228',s)
const gold=s=>paint('38;2;255;196;97',s), white=s=>paint('1;97',s)
const clean=s=>String(s).replace(/[\p{Cc}\p{Bidi_Control}]/gu,' ')
const clip=(s,n)=>clean(s).length>n?clean(s).slice(0,n-3)+'...':clean(s)
const line=(s='')=>console.log('  '+s)
const key=k=>mint('['+k+']')
const brand={chromium:'Chromium',firefox:'Firefox',webkit:'WebKit',all:'All browsers'}
const reader=createInterface({input:process.stdin,output:process.stdout})
const input=reader[Symbol.asyncIterator]()
const end=Symbol()
async function ask(prompt) {
  process.stdout.write('  '+mint('> ')+prompt+' ')
  const {done,value}=await input.next()
  if(done) throw end
  if(!process.stdin.isTTY) console.log()
  return value.trim().replace(/^"(.*)"$/,'$1')
}
let height=840
let display='',target='demo',browser='chromium',widths='807,812,817',fixed=false,flow='',shots=true,dark=false,discover=false
let notice='',rows=[],latest='',details=[],running=false
function heading(title) {
  if(tty) process.stdout.write('\x1b[2J\x1b[H')
  const n=span()
  line()
  line(paint('1;30;48;2;83;225;192','  ClickSweep  ')+white('   '+title)+blue('   /   Local UI checks'))
  line(blue('─'.repeat(n)))
}
function draw() {
  heading('Terminal')
  line(blue('TARGET        ')+white(target==='demo'?'Checkout demo'+(fixed?'  /  corrected':'  /  original'):clip(display,55)))
  line(blue('BROWSER       ')+brand[browser]+'     '+blue('WIDTHS   ')+clip(widths||'defaults',28)+' × '+height+(discover?' + CSS':''))
  line(blue('CAPTURE       ')+(shots?'Screenshots on':'Screenshots off')+'   /   '+(dark?'Dark':'Light')+'   /   '+(flow?'Custom workflow':target==='demo'?'Review order':'Page load'))
  line()
  const n=span()
  if(!rows.length) {
    line(blue('╭'+'─'.repeat(n-2)+'╮'))
    line(blue('│ ')+mint('READY TO SCAN'.padEnd(n-4))+blue(' │'))
    const hint=target==='demo'&&!flow?(fixed?'Run the corrected checkout to compare results.':'At 812 px the help widget covers Place order. Run the demo to check it.'):'Use test data. Each browser repeats the steps at every width.'
    line(blue('│ ')+clip(hint,n-4).padEnd(n-4)+blue(' │'))
    line(blue('╰'+'─'.repeat(n-2)+'╯'))
  } else {
    matrix(n)
    if(!running) {
      const all=rows.flatMap(r=>r.samples)
      const clear=all.filter(s=>!s.error&&!s.findings.length).length
      const found=all.reduce((total,s)=>total+s.findings.length,0)
      const sep=blue('   /   ')
      line(mint(all.length+' samples')+sep+mint(clear+' clear')+sep+(found?gold:mint)(found+' findings')+(resolved?sep+mint(resolved+' resolved'):''))
    }
    for(const msg of details.slice(-3)) line(gold(clip(msg,n)))
    const first=rows.find(r=>r.issue)?.issue
    if(first) {
      const names=rows.filter(r=>r.issue===first).map(r=>brand[r.engine])
      const text=clip(first+' │ '+names.join(', '),n-14)
      line(gold('╭'+'─'.repeat(n-2)+'╮'))
      line(gold('│ FINDING │ ')+text.padEnd(n-14)+gold(' │'))
      line(gold('╰'+'─'.repeat(n-2)+'╯'))

    }
  }
  if(notice) line(notice)
  if(running) return
  const w=Math.floor((n-4)/3)
  const items=[['R Run scan','B Browser','W Widths'],['T Target','F Toggle fix','D Discover CSS'],['L Load workflow','C Record','S Screenshots'],['M Light / dark','H History','O Open report'],['P Preset','J Projects','E Export'],['Q Quit','I Diagnosis','']]
  line(blue('╭─ Commands '+'─'.repeat(w*3-9)+'╮'))
  for(const row of items) line(blue('│')+row.map(v=>v?' '+key(v[0])+v.slice(1).padEnd(w-4):' '.repeat(w)).join(blue('│'))+blue('│'))
  line(blue('╰'+'─'.repeat(w*3+2)+'╯'))
}
let resolved=0
function span() {return Math.min(90,Math.max(61,(process.stdout.columns||98)-4))}
function matrix(n) {
  const all=[...new Set(rows.flatMap(r=>r.samples.map(s=>s.width)))]
  const shown=all.slice(-Math.min(4,Math.floor((n-15)/14)))
  if(!shown.length) return
  const edge='─'.repeat(13+shown.length*14)
  line(blue('╭'+edge+'╮'))
  line(blue('│ Browser     '+shown.map(w=>'│'+(w+' px').padStart(9)+'    ').join('')+'│'))
  line(blue('├'+edge+'┤'))
  for(const row of rows) {
    const cells=shown.map(width=>{
      const s=row.samples.find(x=>x.width===width)
      return blue('│')+(!s?blue('      —      '):s.error?gold('   × ERROR   '):s.findings.length?gold('   ! ISSUE   '):mint(process.platform==='win32'&&!process.env.WT_SESSION?'   + CLEAR   ':'   ✓ CLEAR   '))
    })
    line(blue('│ ')+white(brand[row.engine].padEnd(12))+cells.join('')+blue('│'))
  }
  line(blue('╰'+edge+'╯'))
  if(shown.length<all.length) line(blue('Showing the last '+shown.length+' of '+all.length+' widths. Open the report for all results.'))
}
function config() {
  const args=['--browser',browser,'--out',out,'--height',String(height)]
  if(widths) args.push(widths.includes(':')?'--range':'--widths',widths)
  if(fixed) args.push('--fixed')
  if(flow) args.push('--flow',flow)
  if(!shots) args.push('--no-shots')
  if(dark) args.push('--dark')
  if(discover) args.push('--discover')
  return options([...args,'--',target])
}
async function run() {
  const opts=config()
  if(flow && (await ask('Each browser repeats these steps at every width. Are you using test data and ready to run? [y/N]')).toLowerCase()!=='y') return
  rows=[]; details=[]; latest=''; running=true
  resolved=0
  let failed=0
  try {
    for(const engine of opts.all?engines:[browser]) {
      const row={engine,samples:[]}
      rows.push(row)
      notice=mint('Scanning '+brand[engine]+' ...')
      draw()
      try {
        const report=await scan({...opts,engine},s=>{
          row.samples.push({width:s.width,findings:s.findings,error:s.error})
          if(tty) draw()
        })
        const dir=await writeReport(report,out)
        latest=join(dir,'index.html')
        resolved+=report.comparison?.resolved.length??0
        row.issues=report.issues
        const first=report.issues[0]
        const err=report.samples.find(s=>s.error)
        if(err) details.push(brand[engine]+' / '+err.error)
        else if(first) row.issue=(first.title==='Button is blocked'?'Blocked':first.title)+': '+first.selector+(first.blocker?' behind '+first.blocker:'')+' │ '+ranges(first.widths)+' px'
      } catch(e) {
        row.error=true; failed++
        details.push(brand[engine]+' / '+e.message)
      }
    }
    const all=rows.flatMap(r=>r.samples)
    const incomplete=all.filter(s=>s.error).length
    notice=failed||incomplete?gold('Incomplete: '+failed+' runs failed, '+incomplete+' sample errors'):''
  } finally { running=false }
}
async function open(file) {
  if(!file||!existsSync(file)) throw Error('Run a scan or pick a report from history first.')
  if(process.platform!=='win32') { notice=clean(file); return }
  await new Promise((ok,fail)=>{
    const p=spawn('explorer.exe',[file],{stdio:'ignore',detached:true})
    p.once('error',fail).once('spawn',()=>{p.unref();ok()})
  })
}
async function recent() {
  const entries=(await history(out)).slice(0,12)
  heading('Recent scans')
  line(blue(' #  DATE (UTC)             BROWSER   TARGET                  RESULT'))
  line(blue('─'.repeat(span())))
  if(!entries.length) line('No terminal scans yet.')
  for(const [i,{report:r}] of entries.entries()) {
    const title=r.demo?(r.fixed?'Checkout fixed':'Checkout original'):r.target
    line(mint(String(i+1).padStart(2))+'  '+blue(r.created.slice(0,16).replace('T',' ')+'    ')+'   '+clean(r.engine).padEnd(10)+clip(title,22).padEnd(24)+(r.status==='clear'?mint('clear'):gold(clean(r.status))))
  }
  line()
  const choice=await ask('Report number, A for full history, or Enter to return:')
  if(!choice) return
  if(choice.toLowerCase()==='a') return open(join(out,'history.html'))
  const entry=entries[Number(choice)-1]
  if(!entry) throw Error('Select a listed report number.')
  latest=join(entry.dir,'index.html')
  await open(latest)
}
async function project() {
  const op=(await ask('Open or save project? [O/S]')).toLowerCase()
  if(!['o','s'].includes(op)) return false
  const path=await ask('Project JSON file:')
  if(!path) return false
  if(op==='s') {
    saveProject(path,{version:1,target,browser,widths,height,flow,watch:'',explore:false,fixed,discover,shots,dark})
    notice=mint('Project saved.')
    return false
  }
  const p=loadProject(path)
  if(p.watch||p.explore) throw Error('This project uses watch or exploration. Open it in the desktop app.')
  display=p.target==='demo'?'':targetURL(p.target).display
  ;({target,browser,widths,height,flow,fixed,discover,shots,dark}=p)
  notice=mint('Project loaded. Check the settings before you run it.')
  return true
}
function explanation(label,value) {
  let wrapped='',prefix=label
  for(const word of clean(value).split(/\s+/)) {
    if(wrapped && wrapped.length+word.length+1>span()-9) {
      line(prefix+wrapped)
      prefix='        '
      wrapped=''
    }
    wrapped+=(wrapped?' ':'')+word
  }
  line(prefix+wrapped)
}
async function diagnose() {
  heading('Diagnosis')
  if(!rows.some(r=>r.issues?.length)) line('No findings in the current scan.')
  for(const row of rows) for(const issue of row.issues??[]) {
    line(gold(brand[row.engine]+' / '+clean(issue.title)+' / '+clean(issue.selector)+' / '+ranges(issue.widths)+' px'))
    explanation(blue('Cause   '),issue.diagnosis??issue.detail)
    explanation(mint('Fix     '),issue.suggestion??'Open the report for details.')
    line()
  }
  await ask('Enter to return.')
}
async function exportLatest() {
  if(!latest) throw Error('Run a scan or select a report in history first.')
  const format=(await ask('Export the last selected report as PDF or CSV?')).toLowerCase()
  if(!['csv','pdf'].includes(format)) throw Error('Choose PDF or CSV.')
  const dest=await ask('New .'+format+' path:')
  if(!dest) return
  const {exportReport}=await import('./dist/export.js')
  await exportReport(dirname(latest),format,dest)
  notice=mint('Saved '+clip(dest,65))
}
try {
  while(true) {
    try {
      draw()
      const cmd=(await ask('Choose a command:')).toLowerCase()
      notice=''
      if(cmd==='q') break
      if(cmd==='r') {await run();continue}
      if(cmd==='h') {await recent();continue}
      if(cmd==='o') {await open(latest);continue}
      if(cmd==='i') {await diagnose(); continue}
      if(cmd==='e') {await exportLatest(); continue}
      if(cmd==='j') { if(!await project()) continue }
      else if(cmd==='p') {
        for(const [name,size] of Object.entries(presets)) line(name.padEnd(12)+size.join(' × '))
        const name=(await ask('Preset name or default:')).toLowerCase()
        if(name==='default') {widths='';height=840}
        else if(Object.hasOwn(presets,name)) { widths=String(presets[name][0]);height=presets[name][1] }
        else throw Error('Choose a preset from the list or type default.')
      } else if(cmd==='t') {
        const value=await ask('Local URL, HTML path or demo:')
        if(!value) continue
        if(value!=='demo') display=targetURL(value).display
        target=value; fixed=false; flow=''
      } else if(cmd==='b') {
        const value=(await ask('Chromium, Firefox, WebKit or all:')).toLowerCase()
        if(![...engines,'all'].includes(value)) throw Error('Choose Chromium, Firefox, WebKit or all.')
        browser=value
      } else if(cmd==='w') {
        const value=await ask('List (390,812), range (804:820) or blank for defaults:')
        if(value) options([value.includes(':')?'--range':'--widths',value,'demo'])
        widths=value
      } else if(cmd==='f') {
        if(target!=='demo') throw Error('Use the demo target to toggle the fix.')
        fixed=!fixed
      } else if(cmd==='l') {
        const value=await ask('JSON path or blank to clear:')
        if(value) options(['--flow',value,'--',target])
        flow=value
      } else if(cmd==='c') {
        if(target==='demo') throw Error('Select a local HTML file or loopback URL first.')
        const dest=await ask('New workflow JSON path:')
        if(!dest) continue
        if(existsSync(dest)) throw Error('Choose a new file.')
        await record(target,dest)
        if(existsSync(dest)) {flow=dest;notice=gold('Review the saved JSON before replay.')}
        else notice='Recording canceled.'
      } else if(cmd==='m') dark=!dark
      else if(cmd==='s') shots=!shots
      else if(cmd==='d') discover=!discover
      else {notice=gold('Choose a command from the menu.');continue}
      rows=[]; details=[]
    } catch(e) {
      if(e===end) break
      notice=gold(clip(e.message,84))
    }
  }
} finally {reader.close()}
