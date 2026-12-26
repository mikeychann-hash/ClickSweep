import { join, resolve } from 'node:path'
import { spawn } from 'node:child_process'
import { createInterface } from 'node:readline/promises'
import { record } from './record.js'
import { options } from './options.js'
import { scan, type Report } from './scan.js'
import { writeReport } from './output.js'

const reader = createInterface({input:process.stdin,output:process.stdout})
const ask = async (label:string) => (await reader.question(label)).trim().replace(/^"(.*)"$/,'$1')

async function check(args:string[],previous?:string) {
  const opts=options(args)
  if (opts.flow && !opts.demo) {
    console.log('The supplied workflow will run once per width against your test app.')
    if ((await ask('Use test data only. Run the workflow? [y/N] ')).toLowerCase()!=='y') return
  }
  console.log()
  const report=await scan(opts,s=>console.log(
    '   '+String(s.width).padStart(4)+' px   '+(s.error?'incomplete':s.findings.length?'issue detected':'clear')
  ))
  const dir=await writeReport(report,opts.out,previous)
  const file=join(dir,'index.html')
  console.log('\n  '+report.status.toUpperCase()+'   '+report.issues.length+' issue(s) across '+report.samples.length+' widths')
  console.log('  '+file+'\n')
  if (process.platform==='win32') {
    const child=spawn('explorer.exe',[file],{stdio:'ignore',detached:true})
    child.on('error',()=>console.log('  Open the file above to see the report.'))
    child.unref()
  }
  return {report,dir}
}

function expected(r:Report|undefined) {
  return r?.status==='issues' && r.issues.length===1 && r.issues[0].rule==='blocked' &&
    r.issues[0].selector==='#place-order' && r.issues[0].blocker==='#help' &&
    r.issues[0].widths.join(',')==='808,809,810,811,812,813,814,815,816'
}

async function start() {
  console.log('\n  ClickSweep  0.5.1   /   Local UI checks\n')
  console.log('  1   Run the checkout demo and verify the fix')
  console.log('  2   Scan a local site or HTML file')
  console.log('  3   Record a workflow in Chromium')
  console.log('  Q   Quit\n')
  const choice=process.argv[2]==='--demo'?'1':(await ask('  Choose an option [1] ')) || '1'
  if (choice.toLowerCase()==='q') return
  if (choice==='1') {
    console.log('\n  Checking whether the help widget covers Place order…')
    const original=await check(['demo'])
    console.log('  Checking the corrected layout…')
    const fixed=await check(['demo','--fixed'],original?.dir)
    if (!expected(original?.report) || fixed?.report.status!=='clear' || fixed.report.comparison?.resolved.length!==9) throw new Error('Unexpected demo result. Review both reports.')
    console.log('  VERIFIED   The button was blocked from 808 to 816 px. All 21 fixed widths passed.')
  } else if (choice==='2') {
    const target=await ask('  Local URL or HTML file path: ')
    if (!target || target==='demo') throw new Error('Choose a local page or use the demo option.')
    const flow=await ask('  Optional JSON workflow file [none]: ')
    const widths=await ask('  Widths (390,768,812) or range (800:824) [auto]: ')
    const args=widths?[widths.includes(':')?'--range':'--widths',widths]:['--discover']
    if (flow) args.push('--flow',resolve(flow))
    const report=await check([...args,'--',target])
    if (report) process.exitCode=report.report.exitCode
  } else if (choice==='3') {
    const target=await ask('  Local URL or HTML path: ')
    const path=await ask('  New workflow file [flow.json]: ')
    await record(target,resolve(path||'flow.json'))
  } else throw new Error('Choose 1, 2 or Q.')
}

try {await start()} catch(err) {
  console.error('  ClickSweep: '+(err instanceof Error?err.message:'Could not complete the scan.'))
  process.exitCode=2
} finally {reader.close()}
