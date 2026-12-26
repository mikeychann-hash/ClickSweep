import test from 'node:test'
import assert from 'node:assert/strict'
import { parseWidths, options, targetURL } from '../dist/options.js'
import { expandWidths } from '../dist/discover.js'
import { inScope } from '../dist/browser.js'
import { ranges, summarize } from '../dist/scan.js'
import { renderHTML } from '../dist/output.js'

test('width lists and inclusive ranges merge without duplicates',()=>{
  assert.deepEqual(parseWidths('810, 807,810','807:816:4'),[807,810,811,815,816])
  assert.deepEqual(parseWidths(undefined,'807:807'),[807])
  assert.deepEqual(parseWidths(),[390,768,812,1024,1440])
  assert.equal(ranges([290,291,292,300,302]),'290–292, 300, 302')
})

test('bad ranges, large sweeps and invalid arguments fail before navigation',()=>{
  for (const range of ['100:300','500:300','300:400','240:2561:4','400:500:0','500','400:500:2:1','400:500:-1'])
    assert.throws(()=>parseWidths(undefined,range))
  for (const args of [['--widths',''],['--widths','399,'],['--height','abc'],['--wait','-1'],['--fail-on','maybe'],['--bad'],['--timeout','200'],['extra']])
    assert.throws(()=>options(['demo',...args]))
  assert.throws(()=>options(['examples/checkout.html','--fixed']))
})

test('discovery always preserves explicit widths under the 80 sample cap',()=>{
  const hinted=Array.from({length:150},(_,i)=>i+300)
  const {widths,omitted}=expandWidths([300,600],hinted)
  assert.equal(widths.length,80)
  assert.equal(new Set(widths).size,80)
  assert.equal(omitted,71)
  assert.ok(widths.includes(300)&&widths.includes(600))
})

test('local target validation and redacted display names',()=>{
  for (const url of ['https://example.org','https://name:pass@localhost','http://localhost.example','ftp://localhost','file:///test','/missing.html'])
    assert.throws(()=>targetURL(url))
  assert.equal(targetURL('http://[::1]:3100/app?q=test#more').display,'http://[::1]:3100/app')
  assert.equal(targetURL('examples/checkout.html').display,'checkout.html')
  const base = new URL('http://127.0.0.1:3000')
  assert.ok(inScope('ws://127.0.0.1:3000/socket',base))
  assert.ok(!inScope('http://127.0.0.1:5000/',base))
  assert.ok(!inScope('https://example.org',base))
  assert.ok(!inScope('file:///other',base))
})

test('status, fail thresholds and incomplete scans are independent',()=>{
  const warning={rule:'name',severity:'warning',selector:'button',title:'No name',detail:'test'}
  const samples=[{width:320,findings:[warning],skipped:0},{width:340,findings:[warning],skipped:0}]
  const opts=options(['demo'])
  const r=summarize(opts,samples,'test')
  assert.equal(r.status,'issues')
  assert.equal(r.exitCode,0)
  assert.deepEqual(r.issues[0].widths,[320,340])
  assert.equal(summarize({...opts,failOn:'warning'},samples,'test').exitCode,1)
  samples[0].error='bad'
  assert.equal(summarize({...opts,failOn:'never'},samples,'test').exitCode,2)
})

test('the report embeds data as JSON without interpreting HTML or replacement patterns',async()=>{
  const opts=options(['demo'])
  opts.display="</script><p id='accidental'>$&</p>"
  const html=await renderHTML(summarize(opts,[{width:412,findings:[],skipped:0}],'test'))
  assert.equal(html.includes("<p id='accidental'>"),false)
  const parsed=JSON.parse(html.split('<script id="data" type="application/json">')[1].split('</script>')[0])
  assert.equal(parsed.target,opts.display)
})
