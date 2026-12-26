// Package the public demo only. Never copy a developer's report folders.
import {copyFile, mkdir, mkdtemp, rm} from 'node:fs/promises'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {options} from '../dist/options.js'
import {scan} from '../dist/scan.js'
import {writeReport} from '../dist/output.js'
import {exportReport} from '../dist/export.js'

const destination=process.argv[2]
if(!destination) throw Error('Choose a new folder for the sample reports.')
await mkdir(destination)
const work=await mkdtemp(join(tmpdir(),'ClickSweep-samples-'))
try {
  const reports=join(work,'reports')
  for(const fixed of [false,true]) {
    const opts=options(['demo','--widths','807,812,817',...(fixed?['--fixed']:[])])
    const report=await scan(opts)
    if(report.status!==(fixed?'clear':'issues')) throw Error('Unexpected checkout result.')
    const dir=await writeReport(report,reports)
    await copyFile(join(dir,'index.html'),join(destination,fixed?'after.html':'before.html'))
  }
  for(const type of ['pdf','csv']) await exportReport(reports,type,join(destination,'findings.'+type))
} finally {
  await rm(work,{recursive:true,force:true})
}
