import test, {after, before} from 'node:test'
import assert from 'node:assert/strict'
import { createServer } from 'node:http'
import { mkdtemp, readFile, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { targetURL } from '../dist/options.js'
import { launch, routeLocal } from '../dist/browser.js'
import { attachRecorder, saveRecording, record } from '../dist/record.js'
import { replay } from '../dist/flow.js'

let browser, server, url
before(async()=>{
  browser=await launch(process.env.CLICKSWEEP_TEST_ENGINE || 'chromium')
  server=createServer((req,res)=>{
    res.setHeader('Content-Type','text/html; charset=utf-8')
    res.end(req.url==='/next'?
      '<!doctype html><button id="next" onclick="this.textContent=123">Continue</button>':
      `<!doctype html><title>Fixture</title>
      <input id="query">
      <label for="optin">Accept</label><input id="optin" type="checkbox">
      <button data-testid="test-hit"><span>Send</span></button>
      <a id="link" href="/next">Next page</a>
      <form><input id="user"><input id="pass" type="password"><button id="login" type="button">Login</button></form>
      <input id="pin" autocomplete="one-time-code"><input data-clicksweep-private id="secret-field">
      <input type="email" id="mail">
      <input id="unrelated"><button id="cancelled" onclick="this.disabled=true">Cancel</button>
      <select id="menu"><option value="a">a</option><option value="b">b</option></select>`)
  })
  await new Promise(ok=>server.listen(0,'127.0.0.1',ok))
  url='http://127.0.0.1:'+server.address().port+'/'
})
after(async()=>{await browser?.close();server?.close()})

async function begin(t) {
  const p=await browser.newPage()
  t.after(()=>p.close())
  p.setDefaultTimeout(7000)
  await routeLocal(p.context(),url)
  const {finished}=await attachRecorder(p,url)
  await p.goto(url)
  const bar=p.locator('[data-clicksweep-recorder]')
  const press=async name=>bar.getByRole('button',{name,exact:true}).click()
  const count=async n=>bar.getByText(n+' / 20 steps',{exact:true}).waitFor()
  const start=async ()=>{await press('Start'); await count(0)}
  const finish=async ()=>{await press('Finish');return finished}
  return {p,bar,press,finished,count,start,finish}
}

test('recorder requires Start and preserves a navigation and child click across documents',async t=>{
  const {p,press,start,finish,count}=await begin(t)
  await p.locator('[data-testid] span').click()
  await press('Move up')
  await press('Move down')
  await start()
  await p.locator('[data-testid] span').click()
  await count(1)
  await p.locator('#link').click()
  await count(2)
  await p.locator('#next').click()
  await count(3)
  const flow=await finish()
  assert.deepEqual(flow.steps,[{click:'[data-testid="test-hit"]'},{click:'#link'},{click:'#next'}])
  const next=await browser.newPage()
  try {
    await next.goto(url)
    await replay(next,flow,2500)
    assert.equal(await next.locator('#next').textContent(),'123')
  }finally{await next.close()}
})

test('text capture is opt-in and skips private fields, credentials and sensitive forms',async t=>{
  const {p,start,finish,count}=await begin(t)
  await start()
  await p.fill('#unrelated','not-saved')
  await p.locator('#optin').check()
  await count(1)
  assert.deepEqual((await finish()).steps,[{check:'#optin'}])

  const other=await begin(t)
  await other.bar.getByRole('checkbox').check()
  await other.start()
  for (const id of ['#user','#pass','#pin','#secret-field','#mail']) await other.p.fill(id,'do-not-save')
  await other.p.click('#login')
  await other.p.fill('#query','visible test value')
  await other.p.locator('#query').press('Enter')
  await other.p.locator('label[for="optin"]').click()
  await other.count(3)
  const flow=await other.finish()
  assert.deepEqual(flow.steps,[{fill:'#query',value:'visible test value'},{press:'#query',key:'Enter'},{check:'#optin'}])
  assert.ok(!JSON.stringify(flow).includes('do-not-save'))
})

test('undo removes a single step, skips unsupported controls, and cancel/close returns no flow',async t=>{
  const {p,start,press,bar,count,finished}=await begin(t)
  await start()
  await p.click('#optin')
  await count(1)
  await press('Undo')
  await count(0)
  await p.locator('#menu').press('ArrowDown')
  await bar.getByText(/Skipped private or unsupported/).waitFor()
  assert.equal(await bar.getByRole('button',{name:'Finish'}).isDisabled(),true)
  await press('Cancel')
  assert.equal(await finished,undefined)
  const other=await begin(t)
  await other.start()
  await other.p.close()
  assert.equal(await other.finished,undefined)
})

test('recording on blur coalesces typing, caps at 20 steps and prevents file replacement',async t=>{
  const {p,bar,start,count,finish}=await begin(t)
  await bar.getByRole('checkbox').check()
  await start()
  await p.locator('#query').pressSequentially('example')
  await p.locator('#query').blur()
  await count(1)
  for(let i=0;i<20;i++) await p.locator('[data-testid]').click()
  await bar.getByText(/20 steps reached/).waitFor()
  const flow=await finish()
  assert.equal(flow.steps.length,20)
  assert.deepEqual(flow.steps[0],{fill:'#query',value:'example'})
  const dir=await mkdtemp(join(tmpdir(),'ClickSweep recorder '))
  t.after(()=>rm(dir,{recursive:true,force:true}))
  const path=join(dir,'flow.json')
  await saveRecording(path,flow)
  await assert.rejects(saveRecording(path,flow),{code:'EEXIST'})
  await assert.rejects(record(url,path),/new .json/)
  assert.deepEqual(JSON.parse(await readFile(path,'utf8')),flow)
})

test('local checkout recording reproduces the review state on another page',async t=>{
  const target=targetURL('examples/checkout.html').url
  const p=await browser.newPage({viewport:{width:812,height:840}})
  t.after(()=>p.close())
  p.setDefaultTimeout(7000)
  await routeLocal(p.context(),target)
  const session=await attachRecorder(p,target)
  await p.goto(target)
  const bar=p.locator('[data-clicksweep-recorder]')
  await bar.getByText('Start',{exact:true}).click()
  await bar.getByText('0 / 20 steps',{exact:true}).waitFor()
  await bar.getByText('Move up',{exact:true}).click()
  await p.locator('#review').click()
  await bar.getByText('1 / 20 steps',{exact:true}).waitFor()
  await bar.getByText('Finish',{exact:true}).click()
  const flow=await session.finished
  assert.deepEqual(flow.steps,[{click:'#review'}])
  assert.equal(session.skipped,false)
  const next=await browser.newPage({viewport:{width:812,height:840}})
  t.after(()=>next.close())
  await next.goto(target)
  await replay(next,flow,3000)
  assert.ok(await next.locator('#place-order').isVisible())
})

test('recorder ignores unauthenticated commands and programmatic text opt-in',async t=>{
  const {p,bar,start,finish,count}=await begin(t)
  const result=await p.evaluate(async()=>{
    const name=Object.getOwnPropertyNames(window).find(key=>/^cs_[a-f0-9]{32}$/.test(key))
    return await window[name]('start',true)
  })
  assert.equal(result,undefined)
  await bar.getByRole('checkbox').evaluate(input=>{input.checked=true})
  await start()
  await bar.getByText(/Text entry is off/).waitFor()
  await p.click('#optin')
  await count(1)
  assert.deepEqual((await finish()).steps,[{check:'#optin'}])
})
