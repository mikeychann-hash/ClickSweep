import test, { after, before, afterEach, beforeEach } from 'node:test'
import assert from 'node:assert/strict'
import { launch } from '../dist/browser.js'
import { detect } from '../dist/detect.js'

let browser, page
before(async () => { browser = await launch(process.env.CLICKSWEEP_TEST_ENGINE || 'chromium') })
after(async () => { await browser?.close() })
beforeEach(async () => {
  page = await browser.newPage({ viewport: { width: 800, height: 600 } })
})
afterEach(async () => { await page?.close() })

async function inspect(body, css = '') {
  await page.setContent(`<!doctype html><meta charset="utf-8"><style>
    body { margin:0; font:16px/20px monospace }
    .box { position:relative; width:140px; height:40px }
    .layer { position:absolute; inset:0; width:100%; height:100%; box-sizing:border-box }
    ${css}
  </style><body>${body}</body>`)
  return page.evaluate(detect)
}

test('blocked button reports both controls and viewport geometry without activating either', async () => {
  const findings = await inspect(`
    <div class="box">
      <button id="order" class="layer"><span>Place order</span></button>
      <button id="help" class="layer"><span>Help</span></button>
    </div>
    <script>document.addEventListener('click', () => document.body.dataset.clicked = 'yes')</script>`)
  assert.equal(findings.length, 1)
  const [issue] = findings
  assert.equal(issue.rule, 'blocked')
  assert.equal(issue.severity, 'error')
  assert.equal(issue.selector, '#order')
  assert.equal(issue.blocker, '#help')
  assert.deepEqual(issue.rect, { x: 0, y: 0, width: 140, height: 40 })
  assert.equal(await page.locator('body').getAttribute('data-clicked'), null)
})

test('children, associated labels, partial overlap and click-through overlays are safe', async () => {
  assert.deepEqual(await inspect(`
    <button class="box"><span class="layer">Continue</span></button>
    <div class="box">
      <input type="checkbox" id="agree" class="layer">
      <label for="agree" class="layer">Agree</label>
    </div>
    <div class="box">
      <a href="#" class="layer">Home</a><div class="layer" style="width:70%"></div>
    </div>
    <div class="box">
      <button class="layer">Go</button><div class="layer" style="pointer-events:none"></div>
    </div>`), [])
})

test('hidden, inert, ignored and offscreen targets do not create blocked-click alerts', async () => {
  const inactive = ['hidden', 'style="display:none"', 'style="visibility:hidden"',
    'style="opacity:0"', 'inert', 'data-clicksweep-ignore']
  const boxes = inactive.map(attrs =>
    `<div class="box" ${attrs}><a class="layer" href="#missing"></a><div class="layer"></div></div>`
  ).join('')
  assert.deepEqual(await inspect(boxes + `
    <div class="box"><button class="layer" disabled>Submit</button><div class="layer"></div></div>
    <div class="box"><button class="layer">Edit</button><div class="layer" data-clicksweep-ignore></div></div>
    <div class="box" style="margin-top:700px"><button class="layer">Send</button><div class="layer"></div></div>`), [])
})

test('modal suppresses background obstructions but still checks its own controls', async () => {
  const issues = await inspect(`
    <button class="box" id="background">Menu</button>
    <div role="dialog" aria-modal="true" class="layer">
      <div class="box"><button id="inside" class="layer">Back</button><div class="layer"></div></div>
    </div>`)
  assert.deepEqual(issues.map(i => [i.rule, i.selector]), [['blocked', '#inside']])
})

test('page overflow identifies the wide element, while a local horizontal scroller is allowed', async () => {
  const wide = '<div id="banner" style="width:900px;height:42px"></div>'
  const issues = await inspect(wide)
  assert.deepEqual(issues.map(i => [i.rule, i.selector]), [['overflow', '#banner']])
  assert.deepEqual(await inspect(`<div style="overflow-x:auto">${wide}</div>`), [])
})

test('clipped copy is detected in both directions and intentional truncation is allowed', async () => {
  const issues = await inspect(`
    <div id="wide">Very long line here</div>
    <div id="tall">One<br>Two</div>
    <div style="text-overflow:ellipsis">Very long line here</div>
    <div style="display:-webkit-box;-webkit-line-clamp:1;-webkit-box-orient:vertical;white-space:normal">
      One two three four
    </div>
    <div><span style="display:block;width:200px;height:10px"></span></div>`,
    'div { overflow:hidden; white-space:nowrap; width:72px; height:20px }')
  assert.deepEqual(issues.map(i => [i.rule, i.selector]), [['clipped', '#wide'], ['clipped', '#tall']])
})

test('image errors require a failed load and do not include image data, alt text or URLs', async () => {
  const issues = await inspect(`
    <img id="missing" src="data:image/png,private-payload" alt="private-alt">
    <img alt="" src="data:image/svg+xml,%3Csvg%20xmlns='http://www.w3.org/2000/svg'%20width='8'%20height='8'/%3E">
    <img alt="No source yet">
    <img hidden src="data:image/png,invalid">`, 'img { width:40px; height:40px }')
  assert.deepEqual(issues.map(i => [i.rule, i.selector, i.severity]), [['image', '#missing', 'error']])
  assert.doesNotMatch(JSON.stringify(issues), /private-|data:image/)
})

test('missing-name warnings respect native labels, ARIA, and text in children', async () => {
  const issues = await inspect(`
    <button data-testid="mystery"><svg width="16" height="16"></svg></button>
    <label for="email">Email</label><input id="email">
    <button aria-label="Back"></button>
    <span id="caption">More</span><button aria-labelledby="caption"></button>
    <button><span>Open</span></button>
    <input type="submit">
    <input type="hidden">`)
  assert.deepEqual(issues.map(i => [i.rule, i.selector, i.severity]),
    [['name', '[data-testid="mystery"]', 'warning']])
})

test('missing anchors exclude valid encoded, named, router and placeholder targets', async () => {
  const issues = await inspect(`
    <div id="item 1"></div><a name="faq"></a>
    <a href="#item%201">Item</a> <a href="#faq">FAQ</a> <a href="#">Placeholder</a>
    <a href="#top">Top</a> <a href="#/home">Home</a> <a href="#!edit">Edit</a>
    <a href="#missing" id="gone">Gone</a>`)
  assert.deepEqual(issues.map(i => [i.rule, i.selector]), [['anchor', '#gone']])
})

test('duplicate IDs still produce distinct selectors resolving to exactly one target', async () => {
  const issues = await inspect('<button id="dup"></button> <button id="dup"></button>')
  assert.equal(issues.length, 2)
  assert.notEqual(issues[0].selector, issues[1].selector)
  for (const issue of issues) assert.equal(await page.locator(issue.selector).count(), 1)
})

test('finding cap gives priority to errors even when many warnings come first', async () => {
  const issues = await inspect('<button></button>'.repeat(105) +
    '<img id="broken" width="24" height="24" src="data:image/png,invalid">')
  assert.equal(issues.length, 100)
  assert.equal(issues[0].rule, 'image')
  assert.ok(issues.slice(1).every(i => i.rule === 'name'))
})

test('contrast measures regular and large text with unrounded AA thresholds',async()=>{
  const issues=await inspect(`
    <p id="small" style="color:#777">Private text</p>
    <p id="small-ok" style="color:#767676">Close pass</p>
    <p id="large" style="font-size:24px;color:#999">Heading</p>
    <p id="large-ok" style="font-size:24px;color:#888">Heading</p>
    <b id="bold-ok" style="font-size:19px;color:#888">Heading</b>
    <b id="bold" style="font-size:18px;color:#888">Subheading</b>
    <span style="font-size:24px;color:#949494">Large pass</span>
    <button disabled style="color:#777;background:#fff">Disabled</button>
    <div aria-disabled="true" style="color:#777">Disabled</div>
    <p data-clicksweep-ignore style="color:#aaa">Ignored</p>
    <div style="color:#666;background:#000"><span id="dark">Low</span></div>`,
    'p { margin:0 } body{background:#fff}')
  assert.deepEqual(issues.map(i=>[i.rule,i.selector]),[
    ['contrast','#small'],['contrast','#large'],['contrast','#bold'],['contrast','#dark']
  ])
  assert.match(issues[0].detail,/4.47:1.*4.5:1/)
  assert.match(issues[1].detail,/3:1 for large/)
  assert.doesNotMatch(JSON.stringify(issues),/Private text/)
})

test('contrast blends sRGB alpha and skips unpredictable backgrounds, shadows and occlusion',async()=>{
  const issues=await inspect(`
    <section style="background:black">
      <span id="alpha-fg" style="color:rgba(255,255,255,.25)">A</span>
      <span id="alpha-bg" style="color:white;background:rgba(255,255,255,.75)">B</span>
      <span id="pass" style="color:white;background:rgba(255,255,255,.1)">C</span>
    </section>
    <p style="background:linear-gradient(#fff,#000)">Gradient</p>
    <p style="text-shadow:1px 0 black">Shadow</p>
    <p style="opacity:.8">Opacity</p>
    <p style="filter:invert(1)">Filters</p>
    <div class="box"><div class="layer">Covered</div><div class="layer"></div></div>
    <p style="margin-top:800px">Outside viewport</p>`,
    'body{background:#fff;color:#bbb}')
  assert.deepEqual(issues.map(i=>i.selector),['#alpha-fg','#alpha-bg'])
})

test('image alternatives, including decorative and ARIA-named images, avoid noisy duplicate warnings',async()=>{
  const img=attrs=>`<img ${attrs} width="40" height="40" src="data:image/svg+xml,%3Csvg%20xmlns='http://www.w3.org/2000/svg'%20width='8'%20height='8'/%3E">`
  const issues=await inspect('<span id="caption">Map</span>'+[
    'id="needs-alt"', 'alt=""', 'alt="Map"', 'aria-label="Map"', 'aria-labelledby="caption"',
    'role="presentation"', 'role="none"', 'aria-hidden="true"', 'hidden'
  ].map(img).join(''))
  assert.deepEqual(issues.map(i=>[i.rule,i.selector]),[['alt','#needs-alt']])
})

test('icon-only control names ignore hidden text, including hidden children',async()=>{
  const issues=await inspect(`
    <button id="icon"><span aria-hidden="true">?</span></button>
    <button id="hidden"><span hidden>Name</span></button>
    <button id="good"><span aria-hidden="true">?</span>Help</button>
    <button aria-label="Help"><span aria-hidden="true">?</span></button>`)
  assert.deepEqual(issues.map(i=>[i.rule,i.selector]),[['name','#icon'],['name','#hidden']])
})

test('private elements use positional selectors and deeply nested controls have bounded locators',async()=>{
  const issues=await inspect(`
    <div data-clicksweep-private id="privateId"><input id="privateField" data-cy="privateMarker"></div>
    <input type="password" id="privatePassword">
    ${'<div>'.repeat(120)}<button></button>${'</div>'.repeat(120)}`)
  assert.equal(issues.length,3)
  assert.doesNotMatch(JSON.stringify(issues),/private/i)
  for (const issue of issues) {
    assert.ok(issue.selector.length<=300)
    assert.equal(await page.locator(issue.selector).count(),1)
  }
})

test('large DOM benchmark covers late errors and limits warning payloads', {timeout:60000}, async t=>{
  await page.setContent(`<!doctype html><style>body{margin:0}section{height:25px}</style><body>
    ${'<section><a href="#end">Link</a><button>Action</button></section>'.repeat(4000)}
    ${'<button></button>'.repeat(130)}
    <img id="end" src="data:image/png,invalid" width="28" height="28" alt="failed">`)
  // Force layout before starting the DOM inspection timer.
  const size=await page.evaluate(()=>document.body.getBoundingClientRect() && document.querySelectorAll('body *').length)
  const started=performance.now()
  const issues=await page.evaluate(detect)
  const elapsed=performance.now()-started
  t.diagnostic(size+' elements and '+issues.length+' findings in '+elapsed.toFixed(0)+' ms')
  assert.ok(size>=12000)
  assert.equal(issues.length,100)
  assert.equal(issues[0].selector,'#end')
  assert.equal(issues[0].rule,'image')
  assert.ok(elapsed<30000,'DOM inspection exceeded 30 s')
})
