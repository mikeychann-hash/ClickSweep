'use strict'
const $ = id => document.getElementById(id)
const data = JSON.parse($('data').textContent)
const samples = data.samples
const node = (tag,text,cls) => {
  const el = document.createElement(tag)
  if (text != null) el.textContent = text
  if (cls) el.className = cls
  return el
}
const tips = {
  contrast:'Increase the contrast between this text and its background. Check the normal and dark color schemes.',
  alt:'Describe a meaningful image in its alt attribute. Use an empty alt for decorative images.',
  blocked:'Move the covering element or reserve space for it. Check that the target receives clicks at the affected widths and on either side.',
  overflow:'Inspect the width and minimum width of the selected element and its parents. Check whether long content can wrap.',
  clipped:'Check the box height, wrapping and overflow rules. Confirm that truncation is intentional.',
  image:'Check the image path and format. Local scans also skip resources outside the target scope.',
  name:'Add a visible label or accessible name. Confirm the result in the accessibility tree.',
  anchor:'Check the fragment against the target ID, including its capitalization.'
}
function status(s) {
  if (s.error) return 'incomplete'
  return s.findings.some(f=>f.severity==='error') ? 'error' : s.findings.length ? 'warning' : 'pass'
}
function ranges(arr) {
  const parts=[]
  for (let i=0;i<arr.length;i++) {
    const start=arr[i]
    while (arr[i+1]===arr[i]+1) i++
    parts.push(start===arr[i]?start:start+'–'+arr[i])
  }
  return parts.join(', ')+' px'
}
const counts = {pass:0,warning:0,error:0,incomplete:0}
const labels = {pass:'Clear',warning:'Warning',error:'Error',incomplete:'Incomplete'}
let index = 0
for (const [i,s] of samples.entries()) {
  const tone=status(s)
  counts[tone]++
  const b=node('button',null,'tick '+tone)
  b.title=s.width+' px · '+labels[tone]
  if (data.comparison) {
    const d=data.comparison
    const change=d.added.some(c=>c.width===s.width)?'new':d.resolved.some(c=>c.width===s.width)?'resolved':''
    if (change) {b.classList.add('has-'+change);b.title+=' · '+change}
  }
  b.setAttribute('aria-label',b.title)
  b.append(node('i'),node('span',s.width))
  b.onclick=()=>select(i)
  b.onkeydown=e=>{
    const d=e.key==='ArrowLeft'?-1:e.key==='ArrowRight'?1:0
    if (d && samples[i+d]) {
      e.preventDefault()
      select(i+d)
      $('ticks').children[i+d].focus()
    }
  }
  $('ticks').append(b)
}
for (const [tone,count] of Object.entries(counts)) {
  if (count) $('legend').append(node('span',labels[tone]+' '+count,tone))
}
$('title').textContent=data.title
$('target').textContent=data.target
$('mode').textContent=(data.demo?(data.fixed?'Fixed demo':'Demo')+' · ':'')+data.scheme+' mode'
$('state').textContent=counts.incomplete?'Scan incomplete':'Scan complete'
$('state').className=counts.incomplete?'incomplete':'pass'
$('when').textContent=new Date(data.created).toLocaleString(undefined,{month:'short',day:'numeric',year:'numeric',hour:'numeric',minute:'2-digit'})
$('total').textContent=samples.length
$('affected').textContent=samples.filter(s=>s.findings.length).length
$('issues').textContent=data.issues.length
$('version').textContent='ClickSweep '+data.version+'   /   '+data.engine+' '+data.browser
const comparison=data.comparison
if (comparison) {
  $('diffbar').hidden=false
  $('since').textContent=new Date(comparison.created).toLocaleString()+' · Counted per width'
  $('totals').append(node('span',comparison.resolved.length+' resolved','good'),
    node('span',comparison.added.length+' new',comparison.added.length?'bad':''),
    node('span',comparison.remaining+' persistent'))
  if (comparison.unverified.length) $('totals').append(node('span',comparison.unverified.length+' unchecked','bad'))
}
if (!data.photos) $('missing').textContent='Screenshots disabled for this scan'
const messages=[]
if (samples.some(s=>s.unreadable)) messages.push('ClickSweep couldn’t read some stylesheets. Try a local server or enter the widths yourself.')
if (data.omitted) messages.push('The 80-width limit omitted '+data.omitted+' suggested widths.')
if (counts.incomplete) messages.push('Some widths were incomplete. Select a purple marker for details.')
if (samples.some(s=>s.skipped)) messages.push('External resources were blocked. Verify findings using local assets.')
if (samples.some(s=>s.findings.length>=100)) messages.push('Only the first 100 findings per width are shown.')
if (messages.length) {
  $('notice').hidden=false
  $('notice').textContent=messages.join(' ')
}
for (const step of ['Open '+data.target,...data.steps,'Inspect the page after '+data.wait+' ms']) {
  $('steps').append(node('li',step))
}
function fact(label,value) {
  const el=node('div',null,'fact')
  el.append(node('span',label),node('code',value))
  $('details').append(el)
}
function inspector(sample,f) {
  const panel=node('section',null,'inspector')
  const heading=node('strong','Element inspector')
  const actions=node('div',null,'switch')
  actions.setAttribute('role','group')
  actions.setAttribute('aria-label','Inspect element')
  const geometry=node('div',null,'geometry')
  const label=node('code')
  const bounds=node('div')
  const location=node('div')
  geometry.append(label,bounds,location)
  const marker=$('marker')
  function inspect(rect,selector,role) {
    for(const button of actions.children) button.setAttribute('aria-pressed',String(button.textContent===role))
    label.textContent=selector
    const {x,y,width,height}=rect
    const a=Math.max(0,x),b=Math.max(0,y),c=Math.min(sample.width,x+width),d=Math.min(data.height,y+height)
    bounds.textContent=Math.round(width)+' × '+Math.round(height)+' CSS px · x '+Math.round(x)+' · y '+Math.round(y)
    marker.hidden=true
    marker.dataset.role=role
    if(!sample.shot) location.textContent='Geometry only. No screenshot available.'
    else if(a>=c || b>=d) location.textContent='This element is outside the screenshot.'
    else {
      Object.assign(marker.style,{
        top:100*b/data.height+'%',left:100*a/sample.width+'%',width:100*(c-a)/sample.width+'%',height:100*(d-b)/data.height+'%'
      })
      marker.hidden=false
      location.textContent=role==='Target'?'Red outline in After view':'Blue outline in After view'
    }
  }
  function control(role,rect,selector) {
    const button=node('button',role)
    button.onclick=()=>{
      inspect(rect,selector,role)
      setView('after')
      if(!marker.hidden) $('frame').scrollIntoView({block:'nearest'})
    }
    actions.append(button)
  }
  control('Target',f.rect,f.selector)
  if(f.blockerRect) control('Covering element',f.blockerRect,f.blocker)
  inspect(f.rect,f.selector,'Target')
  panel.append(heading,actions,geometry)
  return panel
}
function showFinding(n) {
  const sample=samples[index],f=sample.findings[n],pane=$('details')
  const tone=sample.error?'incomplete':f?.severity||'pass'
  $('badge').className=tone
  $('badge').textContent=labels[tone]
  $('marker').hidden=true
  pane.replaceChildren()
  if (sample.error) pane.append(node('p',sample.error))
  if (!f) {
    pane.append(node('h3',sample.error?'Check interrupted':'No issues detected'),
      node('p',sample.error?'Review the workflow and try this width again.':'All eight checks ran on this page state at '+sample.width+' px.'))
    return
  }
  pane.append(node('h3',f.title),node('p',f.detail))
  fact('Target',f.selector)
  if (f.blocker) fact('Covered by',f.blocker)
  const match=data.issues.find(i=>i.rule===f.rule && i.selector===f.selector && i.blocker===f.blocker)
  if (match) fact('Affected widths',ranges(match.widths))
  pane.append(inspector(sample,f))
  if (f.diagnosis) pane.append(node('strong','Diagnosis'),node('p',f.diagnosis))
  const tip=node('div',null,'tip')
  tip.append(node('strong','Suggested fix'),node('div',f.suggestion||tips[f.rule]))
  pane.append(tip)
}
let mode='after', sequence=0
function boundary() {
  const x=$('split').value
  $('old').style.clipPath='inset(0 '+(100-x)+'% 0 0)'
  $('divider').style.left=x+'%'
}
$('split').oninput=boundary
async function setView(next) {
  mode=next
  const k=++sequence
  const s=samples[index]
  for (const b of document.querySelectorAll('[data-view]')) b.setAttribute('aria-pressed',String(b.dataset.view===mode))
  const split=mode==='split'
  $('pixels').textContent=''
  $('divider').hidden=$('sliderbar').hidden=!split
  $('old').hidden=mode!=='before' && !split
  $('marker').style.visibility=mode==='after'?'visible':'hidden'
  $('diff').hidden=true
  if (split) boundary()
  else $('old').style.clipPath='none'
  if (mode!=='diff') return
  try {
    await Promise.all([$('old').decode(),$('shot').decode()])
    if (k!==sequence) return
    const c=$('diff'), w=c.width=s.width, h=c.height=data.height
    const ctx=c.getContext('2d',{willReadFrequently:true})
    ctx.drawImage($('old'),0,0,w,h)
    const before=ctx.getImageData(0,0,w,h).data
    ctx.drawImage($('shot'),0,0,w,h)
    const img=ctx.getImageData(0,0,w,h), pixels=img.data
    let count=0
    for (let i=0;i<pixels.length;i+=4) {
      const d=Math.max(Math.abs(before[i]-pixels[i]),Math.abs(before[i+1]-pixels[i+1]),Math.abs(before[i+2]-pixels[i+2]))
      if (d>32) { count++; pixels[i]=225;pixels[i+1]=24;pixels[i+2]=91 }
      else {const gray=155+(pixels[i]+pixels[i+1]+pixels[i+2])/8; pixels[i]=pixels[i+1]=pixels[i+2]=gray}
    }
    ctx.putImageData(img,0,0)
    c.hidden=false
    $('pixels').textContent=(100*count/(w*h)).toFixed(2)+'% changed pixels'
  } catch {if(k===sequence)$('pixels').textContent='Comparison unavailable'}
}
for (const b of document.querySelectorAll('[data-view]')) b.onclick=()=>setView(b.dataset.view)
function showComparison(s) {
  const ready=!!s.previousShot && !!s.shot
  $('compareControls').hidden=!ready
  if (ready) $('old').src=s.previousShot
  else $('old').removeAttribute('src')
  setView(ready?'split':'after')
  if (!comparison) return
  const el=$('delta')
  el.hidden=false
  el.replaceChildren(node('h2','Changes at '+s.width+' px'))
  if (!comparison.compared.includes(s.width)) {
    el.append(node('p','This width could not be compared.'))
    return
  }
  const added=comparison.added.filter(c=>c.width===s.width)
  const resolved=comparison.resolved.filter(c=>c.width===s.width)
  if (!added.length && !resolved.length) el.append(node('p','No findings were introduced or resolved.'))
  for (const [items,label,color] of [[resolved,'Resolved','good'],[added,'New','bad']]) {
    for (const item of items) {
      const line=node('div',null,'fact')
      line.append(node('b',label+' · '+item.rule,color),node('code',item.selector))
      el.append(line)
    }
  }
}
function select(i) {
  index=i
  const sample=samples[i],w=sample.width
  for (const [j,tick] of [...$('ticks').children].entries()) tick.setAttribute('aria-pressed',String(j===i))
  const tick=$('ticks').children[i], scroller=$('scroll')
  const offset=tick.getBoundingClientRect().left-scroller.getBoundingClientRect().left
  if (offset<2 || offset+tick.offsetWidth>scroller.clientWidth-2)
    scroller.scrollLeft+=offset-scroller.clientWidth/2+tick.offsetWidth/2
  $('prev').disabled=i===0
  $('next').disabled=i===samples.length-1
  $('size').textContent=w+' × '+data.height
  $('frame').hidden=$('enlarge').disabled=!sample.shot
  $('missing').hidden=!!sample.shot
  if (sample.shot) {
    $('shot').src=sample.shot
    $('frame').style.width=Math.min(w,510*w/data.height)+'px'
  }
  $('picker').replaceChildren()
  $('picker').hidden=sample.findings.length<2
  sample.findings.forEach((f,k)=>{
    $('picker').append(new Option((k+1)+' · '+f.title+' '+f.selector,String(k)))
  })
  showFinding(0)
  showComparison(sample)
}
$('picker').onchange=()=>{showFinding(Number($('picker').value)); setView('after')}
$('prev').onclick=()=>select(index-1)
$('next').onclick=()=>select(index+1)
$('enlarge').onclick=()=>{
  $('dialogTitle').textContent='Viewport · '+$('size').textContent
  const wrap=node('div',null,'full')
  wrap.style.width=samples[index].width+'px'
  const img=node('img')
  img.src=samples[index].shot
  img.alt='Expanded viewport'
  const mark=node('div',null,'box')
  mark.dataset.role=$('marker').dataset.role
  mark.style.cssText=$('marker').style.cssText
  mark.hidden=$('marker').hidden
  wrap.append(img)
  if (mode==='before' || mode==='split') {
    const old=$('old').cloneNode()
    old.removeAttribute('id')
    wrap.append(old)
    if (mode==='split') {
      const rule=$('divider').cloneNode()
      rule.removeAttribute('id')
      wrap.append(rule)
    }
  } else if (mode==='diff' && !$('diff').hidden) img.src=$('diff').toDataURL()
  else wrap.append(mark)
  $('modalContent').replaceChildren(wrap)
  $('viewer').showModal()
}
$('close').onclick=()=>$('viewer').close()
$('viewer').onclick=e=>{if(e.target===$('viewer')) $('viewer').close()}
let timer
$('brief').onclick=async()=>{
  try {
    await navigator.clipboard.writeText(data.brief)
    $('toast').textContent='Summary copied'
    $('toast').hidden=false
    clearTimeout(timer)
    timer=setTimeout(()=>$('toast').hidden=true,2200)
  } catch {
    $('dialogTitle').textContent='Select and copy the summary'
    const area=node('textarea')
    area.readOnly=true
    area.value=data.brief
    $('modalContent').replaceChildren(area)
    $('viewer').showModal()
    area.select()
  }
}
$('json').onclick=()=>{
  const a=node('a')
  a.href=URL.createObjectURL(new Blob([JSON.stringify(data,(k,v)=>k==='shot'||k==='previousShot'?undefined:v,2)],{type:'application/json'}))
  a.download='report.json'
  a.click()
  setTimeout(()=>URL.revokeObjectURL(a.href),2000)
}
window.addEventListener('resize',()=>{
  const t=$('ticks').children[index]
  $('scroll').scrollLeft+=t.getBoundingClientRect().left-$('scroll').getBoundingClientRect().left+
    (t.offsetWidth-$('scroll').clientWidth)/2
})
const priority=counts.incomplete?'incomplete':counts.error?'error':counts.warning?'warning':'pass'
const choices=samples.filter(s=>status(s)===priority)
const changed=choices.filter(s=>comparison && [...comparison.resolved,...comparison.added].some(c=>c.width===s.width))
const candidates=changed.length?changed:choices
const choice=candidates[Math.floor(candidates.length/2)]
select(samples.indexOf(choice))
