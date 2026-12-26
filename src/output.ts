import { recheck } from './recheck.js'
import { mkdir, mkdtemp, readFile, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import type { Report } from './scan.js'
import { previous, history, compare, writeHistory } from './history.js'

export async function renderHTML(report:Report) {
  const [html,style,script] = await Promise.all(['html','css','js'].map(ext=>
    readFile(new URL('../ui/report.'+ext,import.meta.url),'utf8')))
  const json = JSON.stringify(report).replace(/</g,'\\u003c')
  return html.replace('/*STYLE*/',()=>style).replace('/*SCRIPT*/',()=>script).replace('/*DATA*/',()=>json)
}

export async function writeReport(report:Report, dir:string, baseline?:string, failOn?:string) {
  const entries=baseline?[]:await history(dir)
  const prior = baseline ? await previous(baseline)
    : entries.find(e=>e.report.scope===report.scope && e.report.status!=='incomplete' &&
      e.report.samples.length===report.samples.length && e.report.samples.every((s,i)=>s.width===report.samples[i].width))
  if (prior) await compare(report,prior,failOn)
  else if (failOn==='regression') throw new Error('Regression checks need a matching previous scan. Create a baseline first.')
  const html = await renderHTML(report)
  const created = await mkdir(dir,{recursive:true,mode:0o700})
  const out=created ? dir : await mkdtemp(join(dir,'run-'))
  const json=JSON.stringify(report,(key,value)=>key==='shot'||key==='previousShot'?undefined:value,2)+'\n'
  // Write measurements last so readers can distinguish completed scans.
  for (const [name,content] of [['brief.md',report.brief],['recheck.test.mjs',recheck(report)],['index.html',html],['report.json',json]]) {
    await writeFile(join(out,name),content,{flag:'wx',mode:0o600})
  }
  await writeHistory(dir,[...entries,{dir:out,report}])
  return out
}
