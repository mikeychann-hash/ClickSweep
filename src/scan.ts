import { createHash } from 'node:crypto'
import { explore, type Journey } from './explore.js'
import type { Engine } from './browser.js'
import type { Comparison } from './history.js'
import type { Browser } from 'playwright'
import { launch, routeLocal, inScope } from './browser.js'
import { mediaWidths, expandWidths } from './discover.js'
import { detect } from './detect.js'
import { replay } from './flow.js'
import type { Options } from './options.js'
import type { Finding } from './types.js'

export type Sample = {
  width:number
  findings:Finding[]
  skipped:number
  unreadable?:number
  error?:string
  shot?:string
  previousShot?:string
}
export type Issue = Omit<Finding,'rect'|'blockerRect'> & {widths:number[]}
export type Report = {
  engine:Engine
  scope:string
  photos:boolean
  comparison?:Comparison
  version:'0.2.0'|'0.5.0'|'0.5.1'
  created:string
  target:string
  demo:boolean
  fixed:boolean
  customFlow:boolean
  omitted:number
  title:string
  steps:string[]
  height:number
  scheme:'light'|'dark'
  wait:number
  timeout:number
  browser:string
  samples:Sample[]
  issues:Issue[]
  status:'incomplete'|'issues'|'clear'
  exitCode:number
  brief:string
}

export type Plan = Map<string,{journey:Journey;widths:number[]}>
export type Actions = { plan?:Plan; journey?:Journey }

async function inspect(browser:Browser, opts:Options, width:number, actions:Actions, hints?:number[]) {
  const result:Sample = { width, findings:[], skipped:0 }
  const context = await browser.newContext({
    viewport:{width,height:opts.height}, deviceScaleFactor:1, colorScheme:opts.dark?'dark':'light',
    reducedMotion:'reduce', acceptDownloads:false, serviceWorkers:'block'
  })
  let timer:NodeJS.Timeout|undefined
  try {
    const stats = await routeLocal(context, opts.url)
    const page = await context.newPage()
    // Keep focus on the original tab without giving a popup its own workflow.
    context.on('page',popup=>{ if (popup!==page) void popup.close().catch(()=>{}) })
    page.setDefaultTimeout(opts.timeout)
    const response = await page.goto(opts.url, { waitUntil:'load' }).catch(()=>undefined)
    if (response===undefined || (response && !response.ok()) || (!response && !opts.url.startsWith('file:')) ||
        !inScope(page.url(), new URL(opts.url)) || page.url()==='about:blank') {
      result.error = response && !response.ok() ? 'Page returned HTTP '+response.status()+'.'
        : 'Failed to load this local page. Check the address, assets and timeout.'
      return result
    }
    // A successful initial load can be followed by a failed document request.
    // Track navigation responses separately from image and API responses.
    page.on('response', resp=>{
      if (resp.status() >= 400 && resp.request().isNavigationRequest() && resp.frame()===page.mainFrame())
        result.error ??= 'Navigation returned HTTP '+resp.status()+'.'
    })
    if (actions.journey) {
      await page.waitForTimeout(opts.wait)
      const eligible=await explore(page,opts.timeout)
      if (!eligible.some(j=>JSON.stringify(j.steps)===JSON.stringify(actions.journey!.steps))) {
        result.error='The discovered control changed before replay. No action taken.'
        return result
      }
    }
    if (opts.flow) {
      try { await replay(page, opts.flow, opts.timeout) }
      catch (err) { result.error ??= err instanceof Error ? err.message : 'Flow failed.' }
    }
    if (opts.wait) await page.waitForTimeout(opts.wait)
    if (page.url()==='about:blank' || !inScope(page.url(), new URL(opts.url))) {
      result.error ??= 'The page left the local target.'
      return result
    }
    timer=setTimeout(()=>{
      result.error??='Page inspection exceeded the time limit.'
      void context.close().catch(()=>{})
    },Math.max(opts.timeout*2,10000))
    if (actions.plan && !result.error) {
      for (const j of await explore(page,opts.timeout)) {
        const key=JSON.stringify(j.steps)
        const plan=actions.plan.get(key)
        if (plan) plan.widths.push(width)
        else if (actions.plan.size<8) actions.plan.set(key,{journey:j,widths:[width]})
      }
    }
    if (hints) {
      const css=await page.evaluate(mediaWidths)
      if (css.unreadable) result.unreadable=css.unreadable
      hints.push(...css.widths)
    }
    result.findings = await page.evaluate(detect)
    result.skipped = stats.skipped
    if (!opts.screenshots) return result
    const mask = [page.locator('input[type=password], input[type=email], input[type=tel], input[autocomplete^="cc-"], [autocomplete="one-time-code"], [data-clicksweep-private]')]
    for (const step of opts.flow?.steps ?? []) if ('fill' in step) mask.push(page.locator(step.fill))
    const frame = await page.screenshot({
      type:'jpeg', quality:85, scale:'css', caret:'hide', mask, maskColor:'#263247',
      timeout:Math.max(3000,opts.timeout)
    })
    result.shot = 'data:image/jpeg;base64,'+frame.toString('base64')
    result.skipped = stats.skipped
  } catch {
    result.error ??= 'Could not inspect or capture this page. Check navigation and page stability.'
  } finally {
    clearTimeout(timer)
    await context.close().catch(()=>{})
  }
  return result
}

export function groupIssues(samples:Sample[]):Issue[] {
  const map = new Map<string,Issue>()
  for (const {findings,width} of samples) for (const f of findings) {
    const key = JSON.stringify([f.rule,f.selector,f.blocker])
    if (!map.has(key)) {
      const {rect,blockerRect,...fields} = f
      map.set(key, {...fields,widths:[]})
    }
    const widths = map.get(key)!.widths
    if (!widths.includes(width)) widths.push(width)
  }
  return [...map.values()].sort((a,b)=>Number(a.severity==='warning')-Number(b.severity==='warning'))
}

export function ranges(widths:number[]) {
  const result:string[]=[]
  for (let i=0;i<widths.length;i++) {
    const start=widths[i]
    while (widths[i+1]===widths[i]+1) i++
    result.push(start===widths[i] ? String(start) : start+'–'+widths[i])
  }
  return result.join(', ')
}

function brief(r:Report) {
  const lines = [
    '# ClickSweep | '+r.title,
    '',
    '- Target: '+r.target,
    '- Browser: '+r.engine+' '+r.browser+' · '+r.scheme+' · '+r.height+' px high',
    '- Sampled widths (CSS px): '+ranges(r.samples.map(s=>s.width)),
    '- Settle time: '+r.wait+' ms. Timeout per action: '+r.timeout+' ms.',
    '- Result: '+r.status,
    ''
  ]
  if (r.steps.length) lines.push('## Steps to reproduce', '', ...r.steps.map((s,i)=> (i+1)+'. '+s),'')
  for (const issue of r.issues) lines.push('## '+issue.title+' ('+issue.severity+')', '',
    '- Rule: '+issue.rule,
    '- Target selector: '+issue.selector,
    ...(issue.blocker ? ['- Covering element: '+issue.blocker] : []),
    '- Affected widths: '+ranges(issue.widths)+' px',
    '- What happened: '+issue.detail,
    '- Diagnosis at '+issue.widths[0]+' px: '+issue.diagnosis,
    '- Suggested fix: '+issue.suggestion, '')
  for (const s of r.samples) if (s.error) lines.push('Incomplete at '+s.width+' px: '+s.error)
  if (r.samples.some(s=>s.unreadable)) lines.push('Some CSS was unreadable. Retry via a loopback server or specify widths.')
  if (r.samples.some(s=>s.skipped)) lines.push('Some external files were blocked. Try again with local copies.')
  if (r.omitted) lines.push(r.omitted+' CSS suggestions were omitted at the 80-width limit.')
  if (r.status!=='clear') lines.push('', 'After the fix, repeat these steps at the affected widths and at the nearest widths that passed.')
  else lines.push('No issues found at the widths and steps listed above.')
  return lines.join('\n')+'\n'
}

export function summarize(opts:Options,samples:Sample[],browser:string,omitted=0):Report {
  const issues = groupIssues(samples)
  const status = samples.some(s=>s.error)?'incomplete':issues.length?'issues':'clear'
  const fails = issues.some(i=>opts.failOn==='warning' || opts.failOn===i.severity)
  const r:Report = {
    engine:opts.engine,photos:opts.screenshots,
    scope:createHash('sha256').update(JSON.stringify([
      opts.demo?'demo':opts.url,opts.flow?.steps,opts.height,opts.dark,opts.engine,opts.wait
    ])).digest('hex'),
    version:'0.5.1',created:new Date().toISOString(),demo:opts.demo,fixed:opts.fixed,customFlow:opts.customFlow,omitted,
    title:opts.demo&&!opts.customFlow ? 'Checkout review' : opts.flow?.name ?? 'Page review',
    target:opts.display,steps:opts.flow?.steps.map(step=>{
      if ('fill' in step) return 'Fill '+step.fill+' (value omitted)'
      if ('press' in step) return 'Press a key on '+step.press+' (key omitted)'
      if ('waitFor' in step) return 'Wait for '+step.waitFor
      if ('check' in step) return 'Check '+step.check
      return 'Click '+step.click
    }) ?? [],
    height:opts.height, scheme:opts.dark?'dark':'light',browser,wait:opts.wait,timeout:opts.timeout,
    samples,issues,status, exitCode:status==='incomplete'?2:fails?1:0,brief:''
  }
  r.brief=brief(r)
  return r
}

export async function scan(opts:Options, progress?:(sample:Sample)=>void, actions:Actions={}):Promise<Report> {
  const browser = await launch(opts.engine)
  const samples:Sample[]=[]
  try {
    // Serialize flows to avoid overlapping writes to a shared test backend.
    let widths = [...opts.widths], omitted=0
    if (opts.discover) {
      const hints:number[]=[]
      const first=await inspect(browser,opts,widths[0],actions,hints)
      samples.push(first)
      progress?.(first)
      const expanded=expandWidths(widths,hints)
      omitted=expanded.omitted
      widths=expanded.widths.filter(w=>w!==first.width)
    }
    for (const width of widths) {
      const result = await inspect(browser,opts,width,actions)
      samples.push(result)
      progress?.(result)
    }
    return summarize(opts,samples.sort((a,b)=>a.width-b.width),browser.version(),omitted)
  } finally {
    await browser.close()
  }
}
