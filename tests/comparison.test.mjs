import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtemp, readFile, writeFile, rm, mkdir, rename } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'
import { setTimeout as sleep } from 'node:timers/promises'
import { spawnSync } from 'node:child_process'
import { options } from '../dist/options.js'
import { scan, summarize } from '../dist/scan.js'
import { writeReport } from '../dist/output.js'
import { difference, history } from '../dist/history.js'
import { watchChanges } from '../dist/watch.js'
import { launch } from '../dist/browser.js'

const engine=process.env.CLICKSWEEP_TEST_ENGINE||'chromium'
const temp=async t=>{
  const dir=await mkdtemp(join(tmpdir(),'ClickSweep history '))
  t.after(()=>rm(dir,{recursive:true,force:true,maxRetries:4}))
  return dir
}

test('browser, watch and compare arguments validate before running',()=>{
  assert.equal(options(['demo','--browser','all']).all,true)
  for(const extra of [['--browser','ie'],['--explore'],['--compare','x','--browser','all'],['--watch','missing-file'],['--repeat-flow']])
    assert.throws(()=>options(['demo',...extra]))
  const args=['examples/checkout.html','--watch','examples','--flow','examples/checkout.json']
  assert.throws(()=>options(args),/repeat-flow/)
  assert.ok(options([...args,'--repeat-flow']).watch)
})

const f=(selector,blocker)=>({selector,blocker,title:'Button is blocked',rule:'blocked',severity:'error',
  detail:'obstructed',rect:{x:0,y:0,width:10,height:10}})
function measurement(width,findings=[],error) {return {width,findings,error,skipped:0}}
function report(samples){return summarize(options(['demo']),samples,'test')}

test('regression counts never report a fix on a missing, capped or incomplete width',()=>{
  const base=f('#pay','#help'),other=f('#open','#overlay')
  const a=report([measurement(390,[base]),measurement(391,[base]),measurement(392,[base]),measurement(393,[base]),measurement(394,Array(100).fill(base))])
  const b=report([measurement(390,[base,other]),measurement(391),measurement(392,[],'network'),measurement(394)])
  const d=difference(a,b)
  assert.deepEqual(d.unverified,[392,393,394])
  assert.deepEqual(d.compared,[390,391])
  assert.equal(d.resolved.length,1)
  assert.equal(d.resolved[0].width,391)
  assert.equal(d.added[0].selector,'#open')
  assert.equal(d.remaining,1)
  assert.throws(()=>difference(a,{...b,scope:'mismatch'}),/mismatch/)
})

test('history selects a compatible predecessor and flags newly introduced problems',async t=>{
  const root=join(await temp(t),'output')
  const a=report([measurement(360)])
  const b=report([measurement(360,[f('#go','#layer')])])
  const c=report([measurement(361)])
  a.title='<booking>'
  await writeReport(a,root)
  const dir=await writeReport(b,root,undefined,'regression')
  assert.notEqual(dir,root)
  assert.equal(b.exitCode,1)
  assert.equal(b.comparison.added.length,1)
  await writeReport(c,root)
  assert.equal(c.comparison,undefined)
  assert.equal((await history(root)).length,3)
  const html=await readFile(join(root,'history.html'),'utf8')
  assert.ok(html.includes('&lt;booking&gt;'))
  const partial=report([measurement(360),measurement(361)])
  await writeReport(partial,root,root,'regression')
  assert.equal(partial.exitCode,2)
  const unchanged=report([measurement(360,[f('#go','#layer')])])
  await writeReport(unchanged,root,dir,'regression')
  assert.equal(unchanged.exitCode,0)
  assert.equal(unchanged.comparison.remaining,1)
})

test('unrelated history file stays intact, and no-shots excludes all screenshot bytes',async t=>{
  const root=await temp(t)
  await writeFile(join(root,'history.html'),'personal project')
  const r=await scan(options(['demo','--browser',engine,'--widths','812','--no-shots']))
  assert.equal(r.samples[0].shot,undefined)
  assert.equal(r.issues[0].rule,'blocked')
  const out=await writeReport(r,root)
  assert.equal(await readFile(join(root,'history.html'),'utf8'),'personal project')
  assert.ok(!(await readFile(join(out,'index.html'),'utf8')).includes('data:image/jpeg;base64,'))
})

test('comparison viewer switches screenshots, highlights pixel changes and supports narrow widths',async t=>{
  const dir=await temp(t), root=join(dir,'after')
  const flags=['demo','--widths','812','--browser',engine,'--wait','0']
  const first=await scan(options(flags))
  const prev=await writeReport(first,join(dir,'before'))
  const next=await scan(options([...flags,'--fixed']))
  await writeReport(next,root,prev,'regression')
  assert.equal(next.comparison.resolved.length,1)
  assert.equal(next.exitCode,0)
  const plain=await readFile(join(root,'report.json'),'utf8')
  assert.ok(!plain.includes('data:image'))
  const b=await launch(engine)
  t.after(()=>b.close())
  const page=await b.newPage()
  page.setDefaultTimeout(8000)
  const errors=[]
  page.on('pageerror',e=>errors.push(e.message))
  await page.goto(pathToFileURL(join(root,'index.html')).href)
  assert.ok(await page.locator('#sliderbar').isVisible())
  await page.locator('#split').focus()
  await page.keyboard.press('ArrowLeft')
  assert.equal(await page.locator('#split').inputValue(),'71')
  await page.locator('[data-view=before]').click()
  assert.ok(await page.locator('#old').isVisible())
  await page.locator('[data-view=after]').click()
  assert.ok(await page.locator('#old').isHidden())
  await page.locator('[data-view=diff]').click()
  await page.locator('#diff').waitFor({state:'visible'})
  assert.ok(parseFloat(await page.locator('#pixels').innerText())>0)
  for (const width of [320,390,768,1440]) {
    await page.setViewportSize({width,height:840})
    assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth),width)
  }
  assert.deepEqual(errors,[])
})

test('watch coalesces saves, ignores reports and never overlaps scans', {timeout:10000}, async t=>{
  const dir=await temp(t), out=join(dir,'reports'), input=join(dir,'view.html')
  await mkdir(out)
  const controller=new AbortController()
  t.after(()=>controller.abort())
  let running=0,count=0
  const result=await watchChanges(dir,out,async()=>{
    assert.equal(++running,1)
    count++
    await writeFile(join(out,'index.html'),String(count))
    if(count===1){
      await writeFile(input,'first')
      await writeFile(input+'.new','second')
      await rename(input+'.new',input)
      await sleep(620)
    } else {await sleep(600);controller.abort()}
    running--
    return count
  },controller.signal)
  assert.equal(result,2)
  assert.equal(count,2)
  await assert.rejects(()=>watchChanges(out,out,async()=>0,controller.signal))
})

test('exploration runs local links and a disclosure, surfacing findings absent from the start state',async t=>{
  const root=await temp(t), out=join(root,'output')
  const path=join(root,'index.html')
  await writeFile(path,'<!doctype html><a href="next.html">Read</a><details><summary>More</summary><button id="empty"></button></details>')
  await writeFile(join(root,'next.html'),'<!doctype html><a href="#absent">Info</a>')
  const r=spawnSync(process.execPath,['dist/cli.js',path,'--out',out,'--browser',engine,'--explore','--widths','412','--wait','50','--fail-on','warning'],{encoding:'utf8',timeout:120000})
  assert.equal(r.status,1,r.stderr+r.stdout)
  const entries=await history(out)
  assert.equal(entries.length,3)
  const base=entries.find(e=>e.dir===out)
  assert.equal(base.report.issues.length,0)
  assert.deepEqual(entries.flatMap(e=>e.report.issues.map(i=>i.rule)).sort(),['anchor','name'])
  for (const e of entries.filter(e=>e.dir!==out)) assert.ok(JSON.parse(await readFile(join(e.dir,'explore-flow.json'),'utf8')).steps.length)
})
