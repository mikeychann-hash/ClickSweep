// Export measurements only. Never load report HTML, captured images, or the target site.
import { writeFile } from 'node:fs/promises'
import { extname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { launch, engines } from './browser.js'
import { previous } from './history.js'
import { groupIssues, ranges, type Report } from './scan.js'
import type { Finding } from './types.js'



function text(value:unknown) {
  return typeof value==='string' ? value.replace(/[\p{Cc}\p{Bidi_Control}]/gu,' ') :
    typeof value==='number' && Number.isFinite(value) ? String(value) : ''
}

function target(report:Report) {
  const name=text(report.target).split(/[?#]/)[0]
  if (/^https?:/i.test(name)) {
    try {
      const url=new URL(name)
      return url.origin+url.pathname
    } catch {return 'Local page'}
  }
  return name.split(/[/\\]/).pop() || 'Local page'
}

function csvRow(values:unknown[]) {
  return values.map(value=>{
    const s=text(value)
    // Defend against formula interpretation even after whitespace or invisible marks.
    const guard=/^[\s\p{Cf}]*[=+@\-＝＋＠－]/u.test(s)?"'":''
    return '"'+guard+s.replaceAll('"','""')+'"'
  }).join(',')
}

function csv(r:Report) {
  const lines=[csvRow(['Created UTC','Target','Browser','Scheme','Height px','Width px','Status','Scan error',
    'Severity','Rule','Title','Selector','Blocker','Detail','Diagnosis','Suggestion'])]
  const common=[new Date(r.created).toISOString(),target(r),r.engine,r.scheme,r.height]
  for (const s of r.samples) {
    const status=s.error?'incomplete':s.findings.length?'issues':'clear'
    const findings:(Finding|undefined)[]=s.findings.length?s.findings:[undefined]
    for (const f of findings) {
      lines.push(csvRow([...common,s.width,status,s.error,f?.severity,f?.rule,f?.title,f?.selector,
        f?.blocker,f?.detail,f?.diagnosis,f?.suggestion]))
    }
  }
  return '\ufeff'+lines.join('\r\n')+'\r\n'
}

function escape(value:unknown) {
  return text(value).replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;')
}

function printLayout(r:Report) {
  const issues=groupIssues(r.samples)
  const errors=r.samples.filter(s=>s.error)
  const clear=r.samples.filter(s=>!s.error&&!s.findings.length)
  const c=r.comparison && Array.isArray(r.comparison.added) && Array.isArray(r.comparison.resolved) && Array.isArray(r.comparison.unverified) ? r.comparison : undefined
  const cards=issues.map(issue=>{
    const f=issue
    return '<article><small>'+escape(f.severity)+' &nbsp; / &nbsp; '+escape(f.rule)+' &nbsp; / &nbsp; '+ranges(issue.widths)+' px</small>'+
      '<h3>'+escape(f.title)+'</h3><code>'+escape(f.selector)+(f.blocker?' behind '+escape(f.blocker):'')+'</code>'+
      '<p>'+escape(f.detail)+'</p>'+(f.diagnosis?'<p><b>Cause</b> &nbsp; '+escape(f.diagnosis)+'</p>':'')+
      (f.suggestion?'<p><b>Suggested fix</b> &nbsp; '+escape(f.suggestion)+'</p>':'')+'</article>'
  })
  return `<!doctype html><html lang="en"><meta charset="utf-8">
    <meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'">
    <title>ClickSweep scan</title><style>
    body{font:11pt/1.45 "Segoe UI",sans-serif;color:#132a40;margin:0;overflow-wrap:anywhere}
    header{background:#112840;color:white;padding:22px;border-radius:9px}
    header b{color:#76efd5;font-size:16pt}h1{font-size:20pt;margin:12px 0 5px}
    h2{font-size:15pt;break-after:avoid}h3{margin:5px 0}
    section{background:#def6ef;color:#005a50;padding:14px;font-weight:bold;margin:12px 0;border-radius:6px}
    article{break-inside:avoid;border:1px solid #ccd9e4;border-left:4px solid #db8100;border-radius:5px;padding:14px;margin:12px 0}
    small{text-transform:uppercase;color:#88430a;font-weight:bold}code{font-size:10pt;color:#395675}
    p{margin:6px 0}footer{border-top:1px solid #ccd9e4;color:#455f77;margin-top:18px;padding-top:10px;font-size:9pt}
    </style><header><b>ClickSweep</b> &nbsp; / &nbsp; ${new Date(r.created).toISOString()}
    <h1>${escape(target(r))}</h1>${escape(r.engine)} &nbsp; / &nbsp; ${escape(r.scheme)} &nbsp; / &nbsp; ${escape(r.height)} px high</header>
    <section>${r.samples.length} widths tested &nbsp; / &nbsp; ${clear.length} clear &nbsp; / &nbsp; ${r.samples.length-clear.length-errors.length} with findings &nbsp; / &nbsp; ${errors.length} incomplete</section>
    <p><b>Widths (px)</b> &nbsp; ${ranges(r.samples.map(s=>s.width))}</p>
    ${c?'<p><b>Changes per width</b> &nbsp; '+escape(c.added.length)+' new, '+escape(c.resolved.length)+' resolved, '+escape(c.remaining)+' persistent, '+escape(c.unverified.length)+' unchecked</p>':''}
    ${errors.map(s=>'<article><b>Incomplete at '+s.width+' px</b><p>'+escape(s.error)+'</p></article>').join('')}
    <h2>${issues.length?'Findings ('+issues.length+')':errors.length?'No findings recorded. Scan incomplete.':'No findings at the tested widths'}</h2>
    ${cards.join('')}<footer>Results cover only the sampled states. Grouped findings show details from the first occurrence. See the local interactive report for individual samples.</footer></html>`
}

async function pdf(r:Report) {
  const html=printLayout(r)
  const browser=await launch('chromium')
  try {
    const page=await browser.newPage({javaScriptEnabled:false,serviceWorkers:'block',acceptDownloads:false,offline:true})
    await page.route('**/*',route=>route.abort())
    await page.setContent(html,{timeout:15000})
    return await page.pdf({format:'A4',printBackground:true,margin:{top:'15mm',bottom:'18mm',left:'15mm',right:'15mm'},
      displayHeaderFooter:true,headerTemplate:'<span></span>',
      footerTemplate:'<div style="width:100%;text-align:center;font:10px sans-serif;color:#536479">ClickSweep &nbsp; / &nbsp; <span class="pageNumber"></span> of <span class="totalPages"></span></div>'})
  } catch {throw new Error('Chromium could not print this report. Try exporting CSV.')}
  finally {await browser.close()}
}

export async function exportReport(dir:string,format:string,destination:string):Promise<void> {
  if (!dir || !destination || !['csv','pdf'].includes(format) || extname(destination).toLowerCase()!=='.'+format)
    throw new Error('Use node dist/export.js <report directory> <pdf|csv> <new file with matching extension>.')
  const entry=await previous(dir).catch(()=>null)
  if (!entry || !engines.includes(entry.report.engine) || text(entry.report.target).length>4096 ||
    !['dark','light'].includes(entry.report.scheme) || !Number.isSafeInteger(entry.report.height) ||
    entry.report.samples.some(s=>s.findings.length>100 || text(s.error).length>4096 ||
    s.width<240 || s.width>2560 || s.findings.some(f=>f.blocker!=null && typeof f.blocker!=='string')))
    throw new Error('Choose a directory containing a valid ClickSweep report.json.')
  const data=format==='pdf'?await pdf(entry.report):csv(entry.report)
  try {await writeFile(destination,data,{flag:'wx',mode:0o600})}
  catch(e) {
    if ((e as NodeJS.ErrnoException).code==='EEXIST') throw new Error('The destination already exists. Choose a new filename.')
    throw new Error('Cannot write the export. Choose an existing writable folder.')
  }
}

if (process.argv[1] && resolve(process.argv[1])===fileURLToPath(import.meta.url)) {
  const args=process.argv.slice(2)
  try {
    await exportReport(args.length===3?args[0]:'',args[1],args[2])
    console.log('Saved '+args[1].toUpperCase()+' report.')
  } catch(error) {
    console.error('ClickSweep: '+(error instanceof Error?error.message:'Export failed.'))
    process.exitCode=2
  }
}
