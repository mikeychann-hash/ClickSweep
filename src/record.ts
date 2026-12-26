import { randomUUID } from 'node:crypto'
import { existsSync } from 'node:fs'
import { writeFile } from 'node:fs/promises'
import { resolve } from 'node:path'
import type { Page } from 'playwright'
import { inScope, launch, routeLocal } from './browser.js'
import { targetURL } from './options.js'
import { parseFlow, type Flow, type Step } from './flow.js'

type Action = 'ready'|'start'|'undo'|'step'|'skip'|'finish'|'cancel'
type State = { active:boolean; count:number; message:string; allowText:boolean; done:boolean; skipped:boolean }
type Send = (token:string, action:Action, value?:unknown)=>Promise<State | undefined>

// Playwright injects this function into every new document, including after a link click.
// The controller lives outside the page so history and opt-in survive local navigation.
function toolbar({binding,token}:{binding:string;token:string}) {
  if (window!==window.top) return
  const send = (window as unknown as Record<string,Send>)[binding]
  const host = document.createElement('div')
  host.setAttribute('data-clicksweep-recorder','')
  host.style.cssText='all:initial!important;position:fixed!important;z-index:2147483647!important;right:10px!important;bottom:10px!important;max-width:calc(100vw - 20px)!important;'
  const shadow=host.attachShadow({mode:'open'})
  shadow.innerHTML=`
    <style>
      *{box-sizing:border-box}
      section{background:#102634;color:#fff;padding:12px;border:1px solid #395062;border-radius:13px;box-shadow:0 6px 32px #0c233e38;
        font:13px/1.4 system-ui,sans-serif;width:360px;max-width:calc(100vw - 20px)}
      .line{display:flex;align-items:center;gap:7px;flex-wrap:wrap}
      strong{font-size:15px;color:#69efbd;letter-spacing:-.4px}
      button{font:600 12px system-ui,sans-serif;border:1px solid #556875;color:white;background:#183442;padding:7px 10px;border-radius:7px;cursor:pointer}
      button:disabled{opacity:.5;cursor:default}
      #dock{margin-left:auto}
      button:focus-visible,input:focus-visible{outline:2px solid #82caff}
      button:not([disabled]):hover{border-color:white}
      #start,#finish{background:#65e6b3;border-color:#65e6b3;color:#12352c}
      #message{margin:9px 0;color:#dfebf4}
      label{display:flex;gap:5px;align-items:center;margin-bottom:10px}
      input{accent-color:#65e6b3}
      [hidden]{display:none}
    </style>
    <section aria-label="ClickSweep recorder">
      <div class="line">
        <strong>ClickSweep</strong><span id="count">Ready</span>
        <button id="dock">Move up</button>
      </div>
      <div id="message" role="status">Use only disposable test data.</div>
      <label id="text-opt"><input id="text" type="checkbox"> Save test text in plain text</label>
      <div class="line">
        <button id="start">Start</button>
        <button id="undo" hidden>Undo</button>
        <button id="finish" hidden>Finish</button>
        <button id="cancel">Cancel</button>
      </div>
    </section>`
  const at = (id:string)=>shadow.getElementById(id)!
  let active=false, allowText=false, top=false
  const display = (state:State|undefined)=>{
    if (!state) return
    if (state.done) { active=false; host.remove(); return }
    active=state.active
    allowText=state.allowText
    at('start').hidden=at('text-opt').hidden=active
    at('undo').hidden=at('finish').hidden=!active
    for (const id of ['undo','finish']) (at(id) as HTMLButtonElement).disabled=!state.count
    at('count').textContent=active ? state.count+' / 20 steps':'Ready'
    at('message').textContent=state.message+(state.skipped?' Some actions were skipped. Review before replay.':'')
  }
  const emit=(action:Action, value?:unknown)=>{
    // Send synchronously before the browser follows a link or submits a form.
    void send(token,action,value).then(display).catch(()=>{ active=false; at('message').textContent='Recorder disconnected.' })
  }
  const command=(id:string, action:()=>void)=>{
    at(id).addEventListener('click',e=>{if(e.isTrusted) action()})
  }
  let consent=false
  const optIn=at('text') as HTMLInputElement
  optIn.addEventListener('click',e=>{if(e.isTrusted) consent=optIn.checked})
  command('start',()=>emit('start',consent && optIn.checked))
  command('undo',()=>emit('undo'))
  command('cancel',()=>emit('cancel'))
  command('finish',()=>emit('finish'))
  command('dock',()=>{
    top=!top
    host.style.removeProperty(top?'bottom':'top')
    host.style.setProperty(top?'top':'bottom','10px','important')
    at('dock').textContent=top?'Move down':'Move up'
  })

  function selector(el:Element) {
    const path:string[]=[]
    for (let n:Element|null=el;n;n=n.parentElement) {
      for (const key of ['id','data-testid','data-test','data-cy']) {
        const id=n.getAttribute(key)
        if (!id || !/^[A-Za-z_][\w-]{0,47}$/.test(id)) continue
        const part=key==='id'?'#'+id:'['+key+'="'+id+'"]'
        if (document.querySelectorAll(part).length===1) return [part,...path].join(' > ')
      }
      let i=1
      for(let prev=n.previousElementSibling;prev;prev=prev.previousElementSibling)
        if (prev.localName===n.localName) i++
      path.unshift(CSS.escape(n.localName)+':nth-of-type('+i+')')
    }
    return path.join(' > ')
  }

  const sensitive=(el:Element)=>{
    const kind=el.getAttribute('type')??''
    if (/^(password|email|tel|file)$/i.test(kind)) return true
    if (el.matches('[data-clicksweep-private]')) return true
    const labels='labels' in el ? (el as HTMLInputElement).labels : null
    const label=labels?Array.from(labels,l=>l.textContent||'').join(' '):''
    const hints=label+' '+['id','name','autocomplete','placeholder','aria-label','data-testid'].map(k=>el.getAttribute(k)||'').join(' ')
    return /pass(word|code|phrase)?|secret|auth|token|card|payment|pin\b|credit|debit|cv[vcd]|csc|security.?code|cc-|ssn|one.time|otp|username|address|e.?mail|phone|mobile|birth|routing|bank|account|api.?key|private/i.test(hints)
  }
  function privateField(el:Element) {
    if(el.closest('[data-clicksweep-private],[data-clicksweep-ignore],[contenteditable=true]') || sensitive(el)) return true
    const form=('form' in el && el.form instanceof HTMLFormElement) ? el.form : el.closest('form')
    return !!form && (form.hasAttribute('data-clicksweep-private') || Array.from(form.elements).some(sensitive))
  }
  function target(event:Event) {
    if (!active || !event.isTrusted || event.composedPath().includes(host)) return
    const el=event.composedPath()[0]
    if (!(el instanceof Element)) return
    if (el.getRootNode()!==document || privateField(el)) { emit('skip'); return }
    return el
  }
  const dirty = new WeakSet<Element>()
  const textBox = (el:Element):el is HTMLInputElement|HTMLTextAreaElement =>
    el instanceof HTMLTextAreaElement || el instanceof HTMLInputElement && ['text','search','number'].includes(el.type)
  function commit(el:Element) {
    if (!dirty.delete(el)) return
    if (!allowText || !textBox(el) || privateField(el) || el.value.length>4096) return emit('skip')
    emit('step',{fill:selector(el), value:el.value})
  }
  window.addEventListener('input',e=>{
    if (!active || !e.isTrusted || e.composedPath().includes(host)) return
    // Defer to blur/Enter so intermediate keystrokes are never sent.
    if(e.target instanceof Element && textBox(e.target)) dirty.add(e.target)
  },true)
  window.addEventListener('blur',e=>{
    if (active && e.isTrusted && e.target instanceof Element) commit(e.target)
  },true)
  window.addEventListener('change',e=>{
    const el=target(e)
    if (!el) return
    if (textBox(el)) return commit(el)
    if (el instanceof HTMLInputElement && ['checkbox','radio'].includes(el.type)) {
      const s=selector(el)
      emit('step',el.checked?{check:s}:{click:s})
    } else emit('skip')
  },true)
  window.addEventListener('keydown',e=>{
    if (e.isComposing || e.repeat || e.ctrlKey || e.shiftKey || e.metaKey || e.altKey || !['Enter','Escape'].includes(e.key)) return
    const el=target(e)
    if (!el || el===document.body || el instanceof HTMLTextAreaElement) return
    if (textBox(el) && !allowText) return emit('skip')
    commit(el)
    emit('step',{press:selector(el),key:e.key})
  },true)
  window.addEventListener('click',e=>{
    const el=target(e)
    if (!el || !e.detail) return // Keyboard activation is captured by keydown.
    const interactive=el.closest('a,button,input,select,textarea,summary,label,[role="button"],[role="link"],[role="tab"],[role="switch"],[role="menuitem"],[aria-pressed],[onclick],[tabindex]')
    if (!interactive) return
    if (privateField(interactive) || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey ||
        interactive.matches('a[download],a[target="_blank"],select')) return emit('skip')
    if (textBox(interactive) || interactive.matches('label,input[type=radio],input[type=checkbox]')) return
    emit('step',{click:selector(interactive)})
  },true)
  host.addEventListener('click',event=>event.stopPropagation())
  const mount=()=>{
    document.documentElement.appendChild(host)
    emit('ready')
  }
  if (document.readyState==='loading') document.addEventListener('DOMContentLoaded',mount,{once:true})
  else mount()
}

/** Install before navigation. Closing or canceling returns no workflow. */
export async function attachRecorder(page:Page,url:string) {
  const binding='cs_'+randomUUID().replaceAll('-','')
  // The binding name is visible to page scripts. Keep a separate session capability.
  const token=randomUUID()
  const target=new URL(url)
  const state:State={active:false,count:0,allowText:false,done:false,skipped:false,message:'Start before interacting. Use disposable test data.'}
  const steps:Step[]=[]
  let complete!:(flow:Flow|undefined)=>void
  const finished = new Promise<Flow|undefined>(resolve=>{complete=resolve})
  const end=(flow?:Flow)=>{
    state.done=true
    complete(flow)
  }
  page.once('close',()=>end())
  page.once('crash',()=>end())
  await page.exposeBinding(binding,({frame},provided:unknown,action:Action,value?:unknown)=>{
    if (provided!==token || frame!==page.mainFrame() || state.done || !inScope(frame.url(),target) || !frame.url().startsWith(target.protocol)) return
    if (action==='cancel') end()
    else if (!state.active && action==='start') {
      state.active=true
      state.allowText=value===true
      state.message=state.allowText?'Test text enabled. Private controls are skipped.':'Clicks and keys only. Text entry is off.'
    } else if (state.active) {
      if (action==='undo') {
        steps.pop()
        state.message='Last step removed. The page stays as it was.'
      } else if (action==='skip') {
        state.skipped=true
        state.message='Skipped private or unsupported input.'
      }
      else if (action==='finish' && steps.length) end(parseFlow({name:'Recorded workflow',steps}))
      else if (action==='step') {
        if (steps.length>=20) { state.skipped=true; state.message='20 steps reached. Undo or finish to continue.' }
        else {
          try {
            const step=parseFlow({name:'Recorded workflow',steps:[value]}).steps[0]
            if ('fill' in step && !state.allowText) throw new Error()
            steps.push(step)
            state.message='Recorded '+Object.keys(step)[0]+'.'
          } catch {state.skipped=true; state.message='Unsupported action skipped. Try a shorter selector.'}
        }
      }
    }
    state.count=steps.length
    return {...state}
  })
  await page.addInitScript(toolbar,{binding,token})
  return {finished,get skipped(){return state.skipped}}
}

export async function saveRecording(dest:string,flow:Flow) {
  const json=JSON.stringify(parseFlow(flow),null,2)+'\n'
  await writeFile(dest,json,{flag:'wx',mode:0o600})
}

export async function record(target:string,dest:string):Promise<void> {
  const {url}=targetURL(target)
  if (!/\.json$/i.test(dest) || existsSync(dest)) throw new Error('Choose a new .json file for the workflow.')
  const browser=await launch('chromium',true)
  try {
    const context=await browser.newContext({acceptDownloads:false, serviceWorkers:'block',viewport:null})
    await routeLocal(context,url)
    const page=await context.newPage()
    context.on('page',other=>{ if (other!==page) void other.close().catch(()=>{}) })
    const session=await attachRecorder(page,url)
    console.log('Press Start in the floating recorder. Text is off by default. Use only disposable test data.')
    console.log('Record up to 20 steps in one tab. Frames, select menus and new tabs are unsupported.')
    const response=await page.goto(url,{timeout:15000,waitUntil:'domcontentloaded'}).catch(()=>undefined)
    if (response===undefined || response && !response.ok() || !inScope(page.url(),new URL(url)))
      throw new Error('Could not load the local page for recording.')
    // Fail explicitly when an app blocks or removes the floating controls.
    await page.locator('[data-clicksweep-recorder]').waitFor({state:'attached',timeout:5000}).catch(()=>{
      if (!page.isClosed()) throw new Error('The recorder could not attach to this document.')
    })
    const flow=await session.finished
    if (!flow) { console.log('Recording canceled. No file saved.'); return }
    if (session.skipped) console.log('Some actions were skipped. Check the workflow before using it.')
    await saveRecording(dest,flow)
    console.log('Saved '+flow.steps.length+' steps to '+resolve(dest)+'. Review the JSON before replaying.')
  } finally {await browser.close()}
}
