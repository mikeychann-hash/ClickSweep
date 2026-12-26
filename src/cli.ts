#!/usr/bin/env node
import { join } from 'node:path'
import { writeFile } from 'node:fs/promises'
import { parseArgs } from 'node:util'
import { help, options, type Options } from './options.js'
import { ranges, scan, type Plan, type Actions } from './scan.js'
import { engines } from './browser.js'
import { record } from './record.js'
import { watchChanges } from './watch.js'
import { writeReport } from './output.js'

function safe(value:string) {
  return value.replace(/[\p{Cc}\p{Bidi_Control}]/gu,' ')
}
function reportError(error:unknown) {
  console.error('ClickSweep: '+safe(error instanceof Error?error.message:'Scan failed.'))
}

async function one(opts:Options,actions:Actions={}) {
  console.log('\n  ClickSweep 0.5.1   /   '+safe(opts.display)+'   /   '+opts.engine+'   /   '+
    opts.widths.length+(opts.discover?' initial widths + CSS discovery':' widths'))
  if (opts.flow) console.log('  Replaying '+safe(opts.flow.name)+' once at each width.')
  const report = await scan(opts,s=>{
    const result = s.error?'INCOMPLETE  '+safe(s.error):s.findings.length?s.findings.length+' finding(s)':'clear'
    console.log('  '+String(s.width).padStart(4)+' px   '+result)
  },actions)
  const dir=await writeReport(report,opts.out,opts.compare,opts.failOn)
  if (actions.journey) await writeFile(join(dir,'explore-flow.json'),JSON.stringify(actions.journey,null,2)+'\n',{flag:'wx',mode:0o600})
  console.log('\n  '+report.status.toUpperCase()+'   /   '+report.issues.length+' unique issue(s)')
  for (const issue of report.issues.slice(0,10)) {
    console.log('  '+issue.severity.toUpperCase()+'   '+safe(issue.title)+'   '+safe(issue.selector)+
      (issue.blocker?' behind '+safe(issue.blocker):'')+'   /   '+ranges(issue.widths)+' px')
  }
  for(const issue of report.issues.slice(0,3)) {
    if ('diagnosis' in issue && typeof issue.diagnosis==='string') console.log('  Cause   '+safe(issue.selector)+'   '+safe(issue.diagnosis))
    if ('suggestion' in issue && typeof issue.suggestion==='string') console.log('  Fix     '+safe(issue.suggestion))
  }
  if (report.comparison) {
    const c=report.comparison
    console.log('  Compared per width   '+c.added.length+' new   '+c.resolved.length+' resolved   '+
      c.remaining+' persistent   '+c.unverified.length+' widths unchecked')
  }
  if (report.samples.some(s=>s.unreadable)) console.log('  Some CSS could not be read. Retry via a loopback server or supply explicit widths.')
  if (report.omitted) console.log('  80-width limit. Omitted '+report.omitted+' CSS suggestions.')
  if (report.samples.some(s=>s.skipped)) console.log('  External resources were blocked. Review the local assets.')
  console.log('  Report   '+safe(join(dir,'index.html'))+'\n')
  return report.exitCode
}

async function run(opts:Options) {
  let code=0
  for (const engine of opts.all?engines:[opts.engine]) {
    try {
      const plan:Plan|undefined=opts.explore?new Map():undefined
      if (plan) console.log('  Exploring a trusted local site. Up to eight separate actions may run per width.')
      code=Math.max(code,await one({...opts,engine},{plan}))
      if (plan) {
        console.log('  '+plan.size+' independent interaction(s) selected.')
        for (const {journey,widths} of plan.values()) {
          code=Math.max(code,await one({...opts,engine,flow:journey,customFlow:true,
            widths:widths.sort((a,b)=>a-b),discover:false,explore:false},{journey}))
        }
      }
    } catch(e) {reportError(e);code=2}
  }
  console.log('  Scan history   '+safe(join(opts.out,'history.html')))
  return code
}

async function main(args:string[]) {
  if (!args.length || args.includes('--help') || args.includes('-h')) {
    console.log(help)
    return 0
  }
  if (args.length===1 && args[0]==='--version') {
    console.log('0.5.1')
    return 0
  }
  if (args[0]==='record') {
    const {positionals,values}=parseArgs({args:args.slice(1),allowPositionals:true,options:{out:{type:'string'}}})
    if (positionals.length!==1 || !values.out) throw new Error('Use record <local page> --out flow.json.')
    await record(positionals[0],values.out)
    return 0
  }
  const opts=options(args)
  if (!opts.watch) return run(opts)
  const ctrl=new AbortController()
  process.once('SIGINT',()=>ctrl.abort())
  process.once('SIGTERM',()=>ctrl.abort())
  if (opts.customFlow) console.log('  Your workflow will run again at every width after changes.')
  console.log('  Watching for saved changes. Ctrl+C to stop.')
  return watchChanges(opts.watch,opts.out,()=>run(opts),ctrl.signal)
}

main(process.argv.slice(2)).then(code=>{process.exitCode=code}).catch(error=>{
  reportError(error)
  process.exitCode=2
})
