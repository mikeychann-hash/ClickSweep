import test, {after,before,beforeEach,afterEach} from 'node:test'
import assert from 'node:assert/strict'
import {mkdtemp,writeFile,mkdir,rm} from 'node:fs/promises'
import {createServer} from 'node:http'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {pathToFileURL} from 'node:url'
import {launch,routeLocal} from '../dist/browser.js'
import {parseFlow,replay} from '../dist/flow.js'
import {explore} from '../dist/explore.js'

let browser,server,page,dir,origin
const html = `<!doctype html>
  <details><summary id="more">Show details</summary><p>Information</p></details>
  <button id="panel" aria-expanded="false" aria-controls="more-data">Show menu</button>
  <div id="more-data" hidden>Menu</div>
  <button id="tab" role="tab" aria-selected="false" aria-controls="more-info">More info</button>
  <section id="more-info" hidden>Settings</section>
  <button id="preview" data-clicksweep-explore>Preview</button>
  <a href="/next">Next</a>
  <script>
    document.addEventListener('click',e=>{
      document.body.dataset.clicked=e.target.id||'link'
      if (e.target.id==='panel') {
        e.target.setAttribute('aria-expanded','true')
        document.getElementById('more-data').hidden=false
      }
      if (e.target.id==='tab') {
        e.target.setAttribute('aria-selected','true')
        document.getElementById('more-info').hidden=false
      }
    })
  </script>`

before(async()=>{
  dir=await mkdtemp(join(tmpdir(),'ClickSweep journeys '))
  server=createServer((req,res)=>{
    res.setHeader('Content-Type','text/html')
    res.end(req.url==='/next'?'<!doctype html><h1>Next page</h1>':html)
  })
  await new Promise(ok=>server.listen(0,'127.0.0.1',ok))
  origin='http://127.0.0.1:'+server.address().port
  browser=await launch(process.env.CLICKSWEEP_TEST_ENGINE || 'chromium')
})
after(async()=>{
  await browser?.close()
  await new Promise(ok=>server.close(ok))
  await rm(dir,{recursive:true,force:true})
})
beforeEach(async()=>{
  page=await browser.newPage()
  await routeLocal(page.context(),origin)
  await page.goto(origin)
})
afterEach(async()=>{await page?.close()})

test('discovery is read-only and returns replayable independent actions',async()=>{
  const journeys=await explore(page,3000)
  assert.equal(journeys.length,5)
  assert.equal(await page.locator('body').getAttribute('data-clicked'),null)
  assert.deepEqual(await explore(page,3000),journeys)
  for (const flow of journeys) {
    assert.deepEqual(parseFlow(flow),flow)
    const fresh=await browser.newPage()
    try {
      await routeLocal(fresh.context(),origin)
      await fresh.goto(origin)
      await replay(fresh,flow,3000)
      const action=flow.steps[0].click
      if (action.startsWith('a[')) {
        await fresh.waitForURL(origin+'/next')
        assert.equal(await fresh.locator('h1').textContent(),'Next page')
      } else {
        const id=await fresh.locator('body').getAttribute('data-clicked')
        assert.ok(['more','panel','tab','preview'].includes(id))
        if (id!=='preview') assert.ok('waitFor' in flow.steps[1])
      }
    } finally {await fresh.close()}
  }
})

test('discovery avoids submitters, private and disabled controls, transactions, query strings and external targets',async()=>{
  await page.setContent(`<!doctype html>
    <form id="payment"><button data-clicksweep-explore>Show</button></form>
    <button data-clicksweep-explore form="payment">Show</button>
    <button data-clicksweep-explore disabled>Open</button>
    <button aria-expanded="false" aria-disabled="true">Menu</button>
    <button data-clicksweep-explore data-clicksweep-private>Preview</button>
    <details data-clicksweep-ignore><summary>Hidden</summary></details>
    <button data-clicksweep-explore="false" aria-expanded="false">Skip</button>
    <button data-clicksweep-explore>Place order</button>
    <button data-clicksweep-explore id="deleteAccount">Show</button>
    <button data-clicksweep-explore>Pay</button>
    <button data-clicksweep-explore type="submit">Submitter</button>
    <button data-clicksweep-explore aria-labelledby="action">More</button><span id="action">Cancel</span>
    <button data-clicksweep-explore aria-label="Pay">Proceed</button>
    <button data-clicksweep-explore aria-label="Buy now">More</button>
    <button>Unmarked</button>
    <button role="tab" aria-selected="true">Current</button>
    <button data-clicksweep-explore hidden>Hidden</button>
    <button data-clicksweep-explore style="opacity:0">Invisible</button>
    <a href="/next" target="_blank">New tab</a>
    <a href="/next" download>Document</a>
    <a href="/next" onclick="return false">Action</a>
    <a href="/next" data-method="post">Action</a>
    <a href="/logout">Leave</a><a href="/remove/item">Remove</a>
    <a href="/pay">Continue</a><a href="/clear">More</a>
    <a href="/next?token=private">Private</a>
    <a href="/path.pdf">Attachment</a>
    <a href="javascript:void(0)">Action</a>
    <a href="http://localhost:1234">Other</a>
    <a href="https://example.org/">Remote</a>
    <a href="#">Jump</a>
    <a href="/help">Help</a>
    <a href="/help">Help again</a>`)
  const found=await explore(page,3000)
  assert.equal(found.length,1)
  assert.equal(await page.locator(found[0].steps[0].click).getAttribute('href'),'/help')
})

test('page base target and URL are honored',async()=>{
  await page.setContent('<base target="_blank"><a href="/help">Help</a>')
  assert.deepEqual(await explore(page,3000),[])
  await page.setContent('<base href="https://example.org/"><a href="/help">Help</a>')
  assert.deepEqual(await explore(page,3000),[])
})

test('actions are bounded, selectors are reproducible and names omit page content',async()=>{
  const links=Array.from({length:100},(_,i)=>'<a href="/article/'+i+'">Private note '+i+'</a>').join('')
  await page.setContent(links+'<div><button data-clicksweep-explore>Preview</button><button data-clicksweep-explore>Preview</button></div>')
  const journeys=await explore(page,3000)
  assert.equal(journeys.length,8)
  assert.equal(new Set(journeys.map(f=>f.name)).size,8)
  assert.doesNotMatch(JSON.stringify(journeys),/Private note/)
  assert.match(journeys[0].steps[0].click,/button/)
  for (const f of journeys) assert.equal(await page.locator(f.steps[0].click).count(),1)
})

test('only existing local HTML links beneath the starting folder are offered',async()=>{
  const root=join(dir,'site')
  await mkdir(root)
  await writeFile(join(dir,'outside.html'),'outside')
  await writeFile(join(root,'index.html'),`<!doctype html>
    <a href="../outside.html">Other directory</a>
    <a href="missing.html">Missing</a>
    <a href="/tmp/fake.txt">Text</a>
    <a href="next.html">Next</a>`)
  await writeFile(join(root,'next.html'),'<!doctype html><p>Local page</p>')
  const local=await browser.newPage()
  try {
    const url=pathToFileURL(join(root,'index.html')).href
    await routeLocal(local.context(),url)
    await local.goto(url)
    const journeys=await explore(local,3000)
    assert.equal(journeys.length,1)
    await replay(local,journeys[0],3000)
    assert.equal(await local.locator('p').textContent(),'Local page')
  } finally {await local.close()}
})

test('a panel that fails to open is caught during replay',async()=>{
  await page.setContent('<button aria-expanded="false" aria-controls="details">Menu</button><aside id="details" hidden>Details</aside>')
  const [flow]=await explore(page,3000)
  assert.ok(flow)
  await assert.rejects(replay(page,flow,700),/step 2 failed/)
  await assert.rejects(explore(page,0),/timeout/)
  await page.goto('about:blank')
  await assert.rejects(explore(page,3000),/local HTML/)
})
