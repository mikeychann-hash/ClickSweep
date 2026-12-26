import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtemp,readFile,writeFile,rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { spawnSync } from 'node:child_process'
import { exportReport } from '../dist/export.js'

async function fixture(t) {
  const dir=await mkdtemp(join(tmpdir(),'ClickSweep export '))
  t.after(()=>rm(dir,{recursive:true,force:true}))
  const finding={severity:'error',rule:'blocked',title:'Button "blocked", order',selector:' =1+2',blocker:'@foo',
    detail:'<b>test</b>',diagnosis:'Overlay',suggestion:'Move the help widget'}
  const report={version:'0.2.0',scope:'test',target:'http://localhost:3000/demo?secret#secret',engine:'webkit',scheme:'dark',height:840,
    created:new Date().toISOString(),steps:['secret'],samples:[{width:390,findings:[],shot:'secret'},
    {width:812,findings:[finding,{...finding,selector:'\t-3'}]},{width:900,error:'Could not load',findings:[]}],issues:[]}
  await writeFile(join(dir,'report.json'),JSON.stringify(report))
  return dir
}
test('CSV includes all samples and diagnostics, quotes cells, guards formulas and omits private fields',async t=>{
  const dir=await fixture(t)
  const file=join(dir,'export.csv')
  await exportReport(dir,'csv',file)
  const csv=await readFile(file,'utf8')
  assert.equal(csv.trim().split('\r\n').length,5)
  assert.match(csv,/"390","clear"/)
  assert.match(csv,/"Button ""blocked"", order","' =1\+2","'@foo"/)
  assert.match(csv,/"' -3"/)
  assert.match(csv,/"Overlay","Move the help widget"/)
  assert.match(csv,/"900","incomplete","Could not load"/)
  assert.doesNotMatch(csv,/secret/)
  await assert.rejects(exportReport(dir,'csv',file),/already exists/)
  assert.equal(await readFile(file,'utf8'),csv)
})
test('standalone CLI prints a PDF from JSON without report HTML',async t=>{
  const dir=await fixture(t)
  const file=join(dir,'export file.PDF')
  const result=spawnSync(process.execPath,['dist/export.js',dir,'pdf',file],{encoding:'utf8',timeout:60000})
  assert.equal(result.status,0,result.stderr)
  const data=await readFile(file)
  assert.equal(data.subarray(0,5).toString(),'%PDF-')
  assert.match(data.subarray(-30).toString(),/%%EOF/)
  assert.ok(data.length>2000)
})
test('rejects mismatched extension, unknown format and invalid JSON',async t=>{
  const dir=await fixture(t)
  await assert.rejects(exportReport(dir,'csv',join(dir,'report.pdf')),/matching extension/)
  await assert.rejects(exportReport(dir,'html',join(dir,'report.html')),/matching extension/)
  await writeFile(join(dir,'report.json'),'{')
  await assert.rejects(exportReport(dir,'pdf',join(dir,'report.pdf')),/valid ClickSweep/)
})
