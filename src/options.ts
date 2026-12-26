import { engines, type Engine } from './browser.js'
import { existsSync, readFileSync, realpathSync, statSync } from 'node:fs'
import { resolve, basename, dirname } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { parseArgs } from 'node:util'
import { parseFlow, type Flow } from './flow.js'

export const help = `ClickSweep 0.5.1   •   local browser checks

  node dist/cli.js demo [--fixed]
  node dist/cli.js record <local target> --out flow.json
  node dist/cli.js <loopback URL or HTML file> [options]

  --browser chromium                 chromium | firefox | webkit | all
  --explore                         Try up to 8 local interactions per width
  --compare DIRECTORY               Pin a matching earlier scan as the baseline
  --watch FILE_OR_FOLDER            Rescan after saved changes, Ctrl+C to stop
  --repeat-flow                     Allow a disposable custom flow on each watch run
  --no-shots                        Omit screenshot capture and comparison
  --preset phone                    compact | phone | tablet | landscape | laptop (viewport only)
  --widths 390,768,812,1024,1440    CSS pixels to test (240–2560)
  --range 800:824[:1]               Inclusive range, optional step
  --discover                        Add widths near CSS media query boundaries
  --height 840                      Viewport height (320–1600)
  --flow workflow.json              Replay user-provided actions at each width
  --dark                            Request the dark color scheme
  --wait 100                        Settle time after actions in ms (0–10000)
  --timeout 5000                    Per navigation/action timeout in ms (250–60000)
  --out clicksweep-report           Report directory (existing reports get a new subfolder)
  --fail-on error                   error | warning | regression | never
  --help                            Print this help

Up to 80 widths per run. Use --widths and --range together to combine.
Scans open fresh contexts. Flows can change data once per width.
Exit 0 below threshold, 1 findings, 2 invalid or incomplete run.
`

function numberIn(value:string, label:string, min:number, max:number) {
  const n = Number(value)
  if (!/^\d+$/.test(value) || n < min || n > max) {
    throw new Error(label+' must be an integer between '+min+' and '+max+'.')
  }
  return n
}

export function parseWidths(list?:string, range?:string, demo=false):number[] {
  if (list === undefined && range === undefined) {
    list = demo ? '390,768,1024,1440' : '390,768,812,1024,1440'
    if (demo) range = '804:820'
  }
  const width = (s:string) => numberIn(s.trim(),'Width',240,2560)
  const widths = new Set(list?.split(',').map(width))
  if (range !== undefined) {
    const parts = range.split(':')
    if (parts.length < 2 || parts.length > 3) throw new Error('Use --range start:end[:step].')
    const start = width(parts[0]), end = width(parts[1])
    const step = numberIn(parts[2] ?? '1','Step',1,2560)
    if (start > end) throw new Error('The start width must be at most the end width.')
    for (let i=start;i<=end;i+=step) widths.add(i)
    widths.add(end)
  }
  if (!widths.size || widths.size > 80) throw new Error('Choose between 1 and 80 widths. Use a larger step for wide ranges.')
  return Array.from(widths).sort((a,b)=>a-b)
}

export function targetURL(target:string) {
  if (/^https?:/i.test(target)) {
    let url: URL
    try { url = new URL(target) } catch { throw new Error('Invalid local URL.') }
    if (!['localhost','127.0.0.1','[::1]'].includes(url.hostname) || url.username || url.password) {
      throw new Error('Use a loopback URL (localhost, 127.0.0.1 or [::1]) without credentials.')
    }
    return {url:url.href, display:url.origin+url.pathname}
  }
  if (!/\.html?$/i.test(target) || !existsSync(target) || !statSync(target).isFile())
    throw new Error('Provide an existing .html file or loopback URL. Try "demo" to get started.')
  return {url:pathToFileURL(realpathSync(target)).href, display:basename(target)}
}

function loadFlow(file:string) {
  let input:unknown
  try {
    if (!statSync(file).isFile() || statSync(file).size>512*1024) throw new Error()
    input = JSON.parse(readFileSync(file,'utf8').replace(/^\uFEFF/,''))
  } catch { throw new Error('Cannot read flow. Choose a valid JSON file up to 512 KiB.') }
  return parseFlow(input)
}

export const presets:Record<string,[number,number]>={
  compact:[360,800],phone:[390,844],tablet:[768,1024],landscape:[1024,768],laptop:[1366,768]
}

export function options(args:string[]) {
  const {values,positionals} = parseArgs({args, allowPositionals:true, options:{
    'repeat-flow':{type:'boolean'}, preset:{type:'string'}, browser:{type:'string'}, explore:{type:'boolean'}, compare:{type:'string'}, watch:{type:'string'},
    'no-shots':{type:'boolean'}, discover:{type:'boolean'}, widths:{type:'string'}, range:{type:'string'}, height:{type:'string'}, out:{type:'string'},
    flow:{type:'string'}, dark:{type:'boolean'}, fixed:{type:'boolean'}, wait:{type:'string'},
    timeout:{type:'string'}, 'fail-on':{type:'string'}
  }})
  if (positionals.length !== 1) throw new Error('Provide exactly one target. See --help.')
  if(values.preset!==undefined) {
    if(!Object.hasOwn(presets,values.preset)) throw new Error('Unknown viewport preset. Choose '+Object.keys(presets).join(', ')+'.')
    if(values.widths!==undefined || values.range!==undefined || values.height!==undefined)
      throw new Error('Use a preset or explicit widths and height.')
    const [width,height]=presets[values.preset]
    values.widths=String(width)
    values.height=String(height)
  }
  const demo = positionals[0] === 'demo'
  if (values.fixed && !demo) throw new Error('--fixed is available only for the demo.')
  const examples = resolve(dirname(fileURLToPath(import.meta.url)), '../examples')
  const target = targetURL(demo ? resolve(examples, 'checkout.html') : positionals[0])
  if (values.fixed) target.url += '?fixed=1'
  const flow: Flow|undefined = values.flow !== undefined ? loadFlow(values.flow)
    : demo ? loadFlow(resolve(examples,'checkout.json')) : undefined
  const failOn = values['fail-on'] ?? 'error'
  if (!['error','warning','never','regression'].includes(failOn)) throw new Error('--fail-on expects error, warning, regression or never.')
  const browser=values.browser??'chromium'
  if (!['all',...engines].includes(browser)) throw new Error('Choose --browser chromium, firefox, webkit or all.')
  if (values.explore && flow) throw new Error('Use --explore on a local page without --flow or demo.')
  if (values.compare!==undefined && (!values.compare.trim() || browser==='all' || values.explore))
    throw new Error('Pin one baseline directory with one browser and one flow.')
  if (values.watch!==undefined && (!values.watch.trim() || !existsSync(values.watch))) throw new Error('Choose an existing file or directory to watch.')
  if (values.watch && values.explore) throw new Error('Use --explore separately from watch mode.')
  if (values.watch && values.flow && !values['repeat-flow']) throw new Error('A watched flow repeats actions on each save. Use --repeat-flow only on disposable test data.')
  if (values['repeat-flow'] && (!values.flow || !values.watch)) throw new Error('--repeat-flow requires --watch and --flow.')
  if (values.out !== undefined && !values.out.trim()) throw new Error('Choose an output directory.')
  return {
    engine:(browser==='all'?'chromium':browser) as Engine,
    all:browser==='all', explore:!!values.explore, screenshots:!values['no-shots'],
    compare:values.compare ? resolve(values.compare):undefined, watch:values.watch ? resolve(values.watch):undefined,
    ...target, demo, discover:!!values.discover, fixed:!!values.fixed, flow, customFlow:values.flow!==undefined,
    widths:parseWidths(values.widths, values.range, demo),
    height:numberIn(values.height ?? '840','Height',320,1600),
    timeout:numberIn(values.timeout ?? '5000','Timeout',250,60000),
    wait:numberIn(values.wait ?? '100','Wait',0,10000),
    dark:!!values.dark, failOn,
    out:resolve(values.out ?? (demo ? (values.fixed?'clicksweep-fixed':'clicksweep-demo'):'clicksweep-report'))
  }
}

export type Options = ReturnType<typeof options>
