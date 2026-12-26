import { readFile, readdir, stat, writeFile, rename } from 'node:fs/promises'
import { join, basename } from 'node:path'
import { randomUUID } from 'node:crypto'
import type { Report, Sample } from './scan.js'
import type { Finding } from './types.js'

export type Change = {width:number,rule:string,selector:string,blocker?:string}
export type Comparison = {
  created:string
  added:Change[]
  resolved:Change[]
  remaining:number
  compared:number[]
  unverified:number[]
}
export type Entry={dir:string;report:Report}

export async function previous(dir:string):Promise<Entry> {
  try {
    const path=join(dir,'report.json')
    if ((await stat(path)).size>32*1024*1024) throw new Error()
    const r:Report=JSON.parse(await readFile(path,'utf8'))
    if ((r.version!=='0.2.0' && r.version!=='0.5.0' && r.version!=='0.5.1') || !r.scope || !Array.isArray(r.samples) || r.samples.length>80 ||
      !r.samples.length || !r.samples.every(s=>Number.isSafeInteger(s.width) && Array.isArray(s.findings) &&
        s.findings.every((f:Finding)=>typeof f.rule==='string' && typeof f.selector==='string')) ||
      !Array.isArray(r.issues) || !Number.isFinite(Date.parse(r.created))) throw new Error()
    return {dir,report:r}
  } catch {throw new Error('No readable ClickSweep report in the selected baseline folder.')}
}

export async function history(root:string,known:Entry[]=[]):Promise<Entry[]> {
  let paths=[root]
  try {
    const files=await readdir(root,{withFileTypes:true})
    paths.push(...files.filter(f=>f.isDirectory() && /^run-[a-zA-Z0-9_-]+$/.test(f.name)).map(f=>join(root,f.name)))
  } catch {return []}
  const entries:Entry[]=[]
  const cache=new Map(known.map(e=>[e.dir,e]))
  // Completed scan folders are immutable. Re-enumerate to include concurrent arrivals.
  for(let i=0;i<paths.length;i+=8) {
    const batch=await Promise.all(paths.slice(i,i+8).map(path=>cache.get(path)??previous(path).catch(()=>undefined)))
    for(const entry of batch) if(entry) entries.push(entry)
  }
  return entries.sort((a,b)=>Date.parse(b.report.created)-Date.parse(a.report.created))
}

function key(f:Finding) {
  return JSON.stringify([f.rule,f.selector,f.blocker])
}

function delta(list:Finding[],other:Finding[],width:number) {
  const keys=new Set(other.map(key))
  return list.filter(f=>!keys.has(key(f))).map(({rule,selector,blocker})=>({rule,selector,blocker,width}))
}

export function difference(before:Report,after:Report):Comparison {
  if (before.scope!==after.scope) {
    throw new Error('Baseline mismatch. Use the same target, workflow, browser, height, color scheme and settle time.')
  }
  const result:Comparison={created:before.created,added:[],resolved:[],remaining:0,compared:[],unverified:[]}
  const widths=new Set([...before.samples,...after.samples].map(s=>s.width))
  for (const w of [...widths].sort((a,b)=>a-b)) {
    const a=before.samples.find(s=>s.width===w), b=after.samples.find(s=>s.width===w)
    if (!a || !b || a.error || b.error || a.findings.length>=100 || b.findings.length>=100) {
      result.unverified.push(w)
      continue
    }
    result.compared.push(w)
    const added=delta(b.findings,a.findings,w)
    result.added.push(...added)
    result.resolved.push(...delta(a.findings,b.findings,w))
    result.remaining+=b.findings.length-added.length
  }
  return result
}

// Load only image data from the last self-contained report. No HTML is executed.
async function frames(entry:Entry):Promise<Map<number,string>> {
  const out=new Map<number,string>()
  try {
    const path=join(entry.dir,'index.html')
    if ((await stat(path)).size>120*1024*1024) return out
    const content=await readFile(path,'utf8')
    const start='<script id="data" type="application/json">'
    const i=content.indexOf(start)
    if (i<0) return out
    const data=JSON.parse(content.slice(i+start.length,content.indexOf('</script>',i)))
    if (data.scope!==entry.report.scope || data.created!==entry.report.created) return out
    for (const s of data.samples as Sample[]) {
      if (s.shot && typeof s.shot==='string' && /^data:image\/jpeg;base64,[a-zA-Z0-9+/]+=*$/.test(s.shot))
        out.set(s.width,s.shot)
    }
  } catch { /* a deleted HTML file does not invalidate the measurements */ }
  return out
}

export async function compare(report:Report,entry:Entry,failOn?:string) {
  const d=difference(entry.report,report)
  if (!d.compared.length && !report.samples.some(s=>s.error) && !entry.report.samples.some(s=>s.error) && !report.samples.some(s=>s.findings.length>=100) && !entry.report.samples.some(s=>s.findings.length>=100)) throw new Error('No comparable samples.')
  report.comparison=d
  if (report.photos && entry.report.photos) {
    const old=await frames(entry)
    for (const s of report.samples) if (s.shot && d.compared.includes(s.width) && old.has(s.width)) s.previousShot=old.get(s.width)
  }
  report.brief+='\n## Compared with '+d.created+'\n\n'+
    d.compared.length+' widths compared. '+d.added.length+' new, '+d.resolved.length+' resolved, '+
    d.remaining+' persistent findings counted per width.\n'
  if (d.unverified.length) report.brief+='Unverified widths (px): '+d.unverified.join(', ')+'.\n'
  if (failOn==='regression') report.exitCode=d.unverified.length?2:d.added.length?1:0
}

function escape(value:unknown) {
  return String(value).replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;').replaceAll('"','&quot;')
}

export async function writeHistory(root:string,known:Entry[]=[]) {
  const rows=(await history(root,known)).map(({dir,report:r})=>{
    const url=dir===root?'index.html':basename(dir)+'/index.html'
    const d=r.comparison
    return '<tr><td><a href="'+escape(url)+'">'+escape(r.title)+'</a><small>'+escape(r.target)+'</small></td><td>'+
      escape(r.created.slice(0,19).replace('T',' '))+'</td><td>'+escape(r.engine)+' · '+escape(r.scheme)+'</td><td>'+
      r.samples.length+'</td><td>'+escape(r.status)+' · '+r.issues.length+'</td><td>'+
      (d && Array.isArray(d.added) && Array.isArray(d.resolved) && Array.isArray(d.unverified)
        ? '+'+d.added.length+' new / '+d.resolved.length+' resolved'+(d.unverified.length?' / '+d.unverified.length+' unchecked':''):'First scan')+'</td></tr>'
  })
  const html='<!doctype html><html lang="en"><meta charset="utf-8">'+
    "<meta http-equiv=\"Content-Security-Policy\" content=\"default-src 'none'; style-src 'unsafe-inline'; base-uri 'none'; form-action 'none'\">"+
    '<meta name="viewport" content="width=device-width, initial-scale=1">'+
    '<title>ClickSweep · Scan history</title><style>body{margin:auto;max-width:1120px;padding:4%;background:#f2f6f8;color:#142932;font:15px/1.6 system-ui}'+
    'section{overflow:auto;border:1px solid #dce5ea;border-radius:14px}table{width:100%;background:white;text-align:left;border-collapse:collapse}'+
    'td,th{padding:15px;white-space:nowrap;border-bottom:1px solid #e5e9ee}th{color:white;background:#12232e}small{display:block;color:#586a75}a{color:#086548;font-weight:700}'+
    'b{color:#087552}tr:hover{background:#edf9f6}</style><b>ClickSweep</b><h1>Scan history</h1><p>Open a scan to inspect its screenshots. Changes count each affected width separately.</p>'+
    '<section><table><thead><tr><th>Scan</th><th>Time (UTC)</th><th>Browser</th><th>Widths</th><th>Result · issues</th><th>Changes</th></tr></thead><tbody>'+rows.join('')+'</tbody></table></section></html>'
  const tmp=join(root,'.history-'+randomUUID()+'.tmp')
  const path=join(root,'history.html')
  // Only maintain an index created by this program.
  try {
    const old=await readFile(path,'utf8')
    if (!old.includes('<title>ClickSweep · Scan history</title>')) return
  } catch(e) {if ((e as NodeJS.ErrnoException).code!=='ENOENT') throw e}
  await writeFile(tmp,html,{flag:'wx',mode:0o600})
  await rename(tmp,path)
}
