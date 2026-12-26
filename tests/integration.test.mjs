import test, { before, after } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join,resolve } from 'node:path'
import { pathToFileURL } from 'node:url'
import { createServer } from 'node:http'
import { spawnSync } from 'node:child_process'
import { launch } from '../dist/browser.js'
import { options } from '../dist/options.js'
import { scan } from '../dist/scan.js'
import { writeReport } from '../dist/output.js'

let root, broken, browser, report
const flags=['--browser',process.env.CLICKSWEEP_TEST_ENGINE || 'chromium']
const run=(...args)=>spawnSync(process.execPath,['dist/cli.js',...args,...flags],{encoding:'utf8',timeout:120000})
const load=async dir=>JSON.parse(await readFile(join(dir,'report.json'),'utf8'))
before(async()=>{
  root=await mkdtemp(join(tmpdir(),'ClickSweep test '))
  broken=join(root,'original')
  browser=await launch(process.env.CLICKSWEEP_TEST_ENGINE || 'chromium')
})
after(async()=>{
  await browser?.close()
  if(root) await rm(root,{recursive:true,force:true})
})

test('CLI catches an unknown narrow CSS range starting at just one clear width',async()=>{
  const r=run('demo','--widths','1024','--discover','--out',broken,'--wait','0')
  assert.equal(r.status,1,r.stderr+r.stdout)
  report=await load(broken)
  assert.equal(report.issues.length,1)
  const issue=report.issues[0]
  assert.equal(issue.selector,'#place-order')
  assert.equal(issue.blocker,'#help')
  assert.deepEqual(issue.widths,Array.from({length:9},(_,i)=>808+i))
  assert.ok(report.samples.every(s=>!s.error && !s.shot && s.skipped===0))
  for(const w of [807,817,1024]) assert.equal(report.samples.find(s=>s.width===w).findings.length,0)
  assert.match(await readFile(join(broken,'brief.md'),'utf8'),/808–816 px/)
})

test('demo fixed run has no findings across every width in the failure interval',async()=>{
  const dir=join(root,'fixed')
  const r=run('demo','--fixed','--range','807:817','--out',dir,'--wait','0')
  assert.equal(r.status,0,r.stderr+r.stdout)
  const fixed=await load(dir)
  assert.equal(fixed.samples.length,11)
  assert.equal(fixed.status,'clear')
  assert.deepEqual(fixed.issues,[])
})

test('real pointer clicks reach the support widget before the fix and place the order after it',async()=>{
  const p=await browser.newPage({viewport:{width:812,height:840}})
  for(const fixed of [false,true]){
    await p.goto(pathToFileURL(resolve('examples/checkout.html')).href+(fixed?'?fixed=1':''))
    await p.locator('#review').click()
    const r=await p.locator('#place-order').boundingBox()
    await p.mouse.click(r.x+r.width/2,r.y+r.height/2)
    assert.equal(await p.locator('#message').textContent(),fixed?'Order placed':'Sonora support')
  }
  await p.close()
})

test('standalone report switches widths, marks the right region, expands, exports and fits narrow screens',async()=>{
  const p=await browser.newPage()
  const errors=[]
  p.on('pageerror',e=>errors.push(e.message))
  await p.goto(pathToFileURL(join(broken,'index.html')).href)
  assert.equal(await p.locator('#size').textContent(),'812 × 840')
  assert.equal(await p.locator('#marker').isVisible(),true)
  assert.match(await p.locator('#details').textContent(),/#help/)
  await p.locator('#prev').click()
  assert.equal(await p.locator('#size').textContent(),'811 × 840')
  await p.locator('#next').click()
  await p.locator('#enlarge').click()
  assert.ok(await p.locator('dialog .box').isVisible())
  await p.keyboard.press('Escape')
  const download=p.waitForEvent('download')
  await p.locator('#json').click()
  const file=await download
  assert.deepEqual(JSON.parse(await readFile(await file.path(),'utf8')),report)
  await p.evaluate(()=>Object.defineProperty(navigator,'clipboard',{value:null}))
  await p.locator('#brief').click()
  assert.equal(await p.locator('textarea').inputValue(),report.brief)
  await p.locator('#close').click()
  for(const width of [320,390,768,1024,1440]){
    await p.setViewportSize({width,height:850})
    await p.locator('.tick[title^="807 "]').click()
    assert.equal(await p.locator('#marker').isVisible(),false)
    await p.locator('.tick[title^="812 "]').click()
    assert.equal(await p.evaluate(()=>document.documentElement.scrollWidth),width)
    const stage=await p.locator('.stage').boundingBox()
    const frame=await p.locator('#frame').boundingBox()
    const marker=await p.locator('#marker').boundingBox()
    assert.ok(frame.x>=stage.x && frame.x+frame.width<=stage.x+stage.width+1)
    assert.ok(marker.x+marker.width<=frame.x+frame.width+1)
  }
  assert.deepEqual(errors,[])
  await p.close()
})

test('blocked step returns incomplete, preserves a screenshot and never prints filled content',async()=>{
  const page=join(root,'local.html'), flow=join(root,'local.json')
  await writeFile(page,'<!doctype html><label>Name<input id="field"></label>')
  await writeFile(flow,JSON.stringify({name:'Edit',steps:[{fill:'#field',value:'PRIVATE_TEST_VALUE'},{click:'#absent'}]}))
  const result=await scan(options([...flags,page,'--flow',flow,'--widths','500','--timeout','1000','--fail-on','never']))
  assert.equal(result.exitCode,2)
  assert.match(result.samples[0].error,/step 2 failed/)
  assert.ok(result.samples[0].shot)
  assert.ok(!JSON.stringify(result).includes('PRIVATE_TEST_VALUE'))
  const saved=await writeReport(result,broken)
  assert.notEqual(saved,broken)
  assert.equal((await load(broken)).status,'issues')
  assert.equal((await load(saved)).status,'incomplete')
})

test('loopback HTTP works, respects color scheme, discards query strings and reports HTTP failures',async()=>{
  const server=createServer((req,res)=>{
    res.setHeader('Content-Type','text/html')
    if (req.url==='/entry') return res.end('<!doctype html><a href="/missing" id="next">Next</a>')
    if (req.url==='/missing') res.statusCode=404
    res.end('<!doctype html><style>@media(prefers-color-scheme:light){a{display:none}}</style><a href="#missing">Jump</a>')
  })
  await new Promise(ok=>server.listen(0,'127.0.0.1',ok))
  try {
    const url='http://127.0.0.1:'+server.address().port
    const dark=await scan(options([...flags,url+'/?name=PRIVATE_QUERY','--widths','512','--dark']))
    assert.ok(!JSON.stringify(dark).includes('PRIVATE_QUERY'))
    assert.equal(dark.issues[0].rule,'anchor')
    assert.equal(dark.exitCode,0)
    const bad=await scan(options([...flags,url+'/missing','--widths','512']))
    assert.equal(bad.exitCode,2)
    assert.match(bad.samples[0].error,/404/)
    const flow=join(root,'nav.json')
    await writeFile(flow,JSON.stringify({name:'Next page',steps:[{click:'#next'}]}))
    const nav=await scan(options([...flags,url+'/entry','--widths','512','--flow',flow]))
    assert.equal(nav.exitCode,2)
    assert.match(nav.samples[0].error,/404/)
  } finally {
    server.close()
  }
})

test('CLI rejects invalid input before scanning',()=>{
  assert.equal(run('demo','--range','800:700').status,2)
  assert.equal(run('demo','--no-such-option').status,2)
  assert.equal(run('--help').status,0)
})

test('a linked stylesheet yields either a width hint or an explicit discovery warning',async()=>{
  await writeFile(join(root,'linked.css'),'@media(min-width:550px){button{width:80px}}')
  const path=join(root,'linked.html')
  await writeFile(path,'<!doctype html><link rel="stylesheet" href="linked.css"><button>Test</button>')
  const r=await scan(options([...flags,path,'--widths','500','--discover','--wait','0']))
  assert.equal(r.status,'clear')
  assert.ok(r.samples.some(s=>s.width===550) || r.samples.some(s=>s.unreadable>0))
})

test('generated regression test detects the demo failure and verifies the correction',async()=>{
  const folder=join(root,'regression')
  const runDemo=run('demo','--widths','812','--out',folder)
  assert.equal(runDemo.status,1)
  const path=join(folder,'recheck.test.mjs')
  const verify=fixed=>{
    const env={...process.env,CLICKSWEEP_FIXED:fixed,CLICKSWEEP_OUT:join(root,'generated')}
    delete env.NODE_TEST_CONTEXT
    return spawnSync(process.execPath,['--test',path],{encoding:'utf8',env,timeout:30000})
  }
  const bad=verify('0')
  assert.equal(bad.status,1,bad.stderr+bad.stdout)
  assert.match(bad.stdout,/#place-order/)
  const good=verify('1')
  assert.equal(good.status,0,good.stderr+good.stdout)
})
