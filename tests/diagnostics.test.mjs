import test, {before,after} from 'node:test'
import assert from 'node:assert/strict'
import {launch} from '../dist/browser.js'
import {detect} from '../dist/detect.js'
import {options} from '../dist/options.js'
import {scan} from '../dist/scan.js'
import {renderHTML} from '../dist/output.js'

const engine=process.env.CLICKSWEEP_TEST_ENGINE||'chromium'
let browser
before(async()=>{browser=await launch(engine)})
after(async()=>{await browser?.close()})

test('findings explain the measured obstruction and allow inspection of either box offline',async()=>{
  const report=await scan(options(['demo','--widths','812,817','--browser',engine]))
  const [issue]=report.issues
  const [hit]=report.samples[0].findings
  assert.match(issue.diagnosis,/position: absolute/)
  assert.match(issue.suggestion,/inset: auto/)
  assert.doesNotMatch(issue.suggestion,/pointer-events/)
  assert.ok(hit.blockerRect.width>hit.rect.width)
  assert.ok(report.brief.includes(issue.suggestion))
  const page=await browser.newPage({viewport:{width:320,height:700}})
  try {
    await page.setContent(await renderHTML(report))
    assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth),320)
    const marker=page.locator('#marker')
    const initial=await marker.boundingBox()
    await page.locator('.inspector button').last().click()
    assert.equal(await page.locator('.geometry code').textContent(),'#help')
    assert.ok((await marker.boundingBox()).width>initial.width)
    await page.locator('#enlarge').click()
    assert.equal(await page.locator('dialog .box').getAttribute('data-role'),'Covering element')
    await page.locator('#close').click()
    await page.locator('#next').click()
    assert.equal(await marker.isVisible(),false)
    await page.locator('#prev').click()
    assert.equal(await page.locator('.geometry code').textContent(),'#place-order')
    delete report.samples[0].shot
    report.photos=false
    await page.goto('about:blank')
    await page.setContent(await renderHTML(report))
    await page.locator('.inspector button').last().click()
    assert.match(await page.locator('.geometry').textContent(),/Geometry only/)
    assert.equal(await marker.isVisible(),false)
  } finally {await page.close()}
})

test('diagnostics address contrast, labels, clipping and broken links without copying page text',async()=>{
  const page=await browser.newPage()
  try {
    await page.setContent('<!doctype html><body style="background:white"><button style="width:40px;height:40px"></button><p style="color:#ddd">secretValue</p><a href="#secretValue">link</a><p style="color:#ddd;white-space:nowrap;overflow:hidden;width:20px">secretValue</p>')
    const hits=await page.evaluate(detect)
    for(const rule of ['contrast','name','anchor','clipped']) {
      const item=hits.find(f=>f.rule===rule)
      assert.ok(item?.diagnosis && item?.suggestion,rule)
      assert.doesNotMatch(item.diagnosis+item.suggestion,/secretValue/)
    }
    assert.match(hits.find(f=>f.rule==='contrast').suggestion,/#000/)
  } finally {await page.close()}
})
