import test from 'node:test'
import assert from 'node:assert/strict'
import {mkdtemp,rm,writeFile,readFile,mkdir} from 'node:fs/promises'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {options} from '../dist/options.js'
import {summarize} from '../dist/scan.js'
import {history} from '../dist/history.js'
import {writeReport} from '../dist/output.js'

test('history reuses old completed runs and discovers new entries across versions',async t=>{
  const folder=await mkdtemp(join(tmpdir(),'ClickSweep history '))
  t.after(()=>rm(folder,{recursive:true,force:true}))
  const sample={width:812,findings:[],skipped:0}
  const opts=options(['demo','--no-shots','--widths','812'])
  const current=summarize(opts,[sample],'local')
  const old={...current,version:'0.2.0',created:'2025-01-01T00:00:00Z'}
  await writeFile(join(folder,'report.json'),JSON.stringify(old))
  const known=await history(folder)
  const extra=join(folder,'run-concurrent')
  await mkdir(extra)
  await writeFile(join(extra,'report.json'),JSON.stringify({...old,created:'2025-02-01T00:00:00Z'}))
  const reloaded=await history(folder,known)
  assert.equal(reloaded.length,2)
  assert.equal(reloaded[1],known[0])
  const dir=await writeReport(current,folder)
  assert.equal(current.comparison.created,'2025-02-01T00:00:00Z')
  const index=await readFile(join(folder,'history.html'),'utf8')
  assert.ok(index.includes("default-src 'none'; style-src 'unsafe-inline'; base-uri 'none'; form-action 'none'"))
  assert.equal(index.split('<tr>').length-1,4)
  assert.equal(JSON.parse(await readFile(join(dir,'report.json'),'utf8')).version,'0.5.1')
})
