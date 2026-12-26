import type { Page } from 'playwright'
import { inScope } from './browser.js'
import { parseFlow, type Step } from './flow.js'

export type Journey = { name:string; steps:Step[] }
type Candidate = { kind:string; click:string; waitFor?:string; href?:string }

// Executed in the document. Discovery never activates a control. No visible
// labels, entered text or URL parameters are used as journey names.
function inspect(root: Element): Candidate[] {
  const output: Candidate[] = []
  const privateArea = 'form,label,[form],[formmethod],[hidden],[inert],[aria-hidden="true"],[aria-disabled="true"],[contenteditable],[data-clicksweep-private],[data-clicksweep-ignore],[data-clicksweep-explore="false"]'
  const controls = 'a[href],button,input,textarea,select,[role="button"],[role="tab"],[role="link"],summary'
  const short = /^[A-Za-z_][A-Za-z0-9_-]{0,47}$/
  const risk = /(?:delete|remove|destroy|erase|clear|reset|cancel|withdraw|revoke|uninstall|forget|logout|signout|signin|login|register|unsubscribe|deactivate|archive|checkout|cart|basket|payment|paynow|paypal|purchase|order|buy|submit|confirm|send|save|publish|transfer|subscribe|donate|booknow|additem|follow|download|export|upload|invite|approve|reject|accept|decline|terminate|disconnect|disable|execute|install|activate|update|create|reboot|restart|shutdown|password|token|secret|billing|refund|upgrade|redeem|charge)/
  const unique = (q:string) => root.querySelectorAll(q).length === 1
  const visible = (el:Element) => el.getClientRects().length > 0 &&
    (el.checkVisibility ? el.checkVisibility({checkOpacity:true,checkVisibilityCSS:true})
      : getComputedStyle(el).visibility === 'visible')

  // Use short static hooks where possible. A structural fallback is constrained
  // to the original element type and the qualifying action attribute.
  function selector(el:Element, qualifier:string) {
    const tag=el.localName
    if (!/^[a-z][a-z0-9-]*$/.test(tag)) return ''
    const id = el.id, test = el.getAttribute('data-testid')
    if (short.test(id) && unique('#'+id)) return tag+'#'+id+qualifier
    if (test && short.test(test) && unique('[data-testid="'+test+'"]'))
      return tag+'[data-testid="'+test+'"]'+qualifier
    for (const cls of el.classList)
      if (short.test(cls) && unique(tag+'.'+cls)) return tag+'.'+cls+qualifier
    if (unique(tag+qualifier)) return tag+qualifier
    const path:string[]=[]
    for (let n:Element|null=el; n && n!==root; n=n.parentElement) {
      if (!/^[a-z][a-z0-9-]*$/.test(n.localName)) return ''
      let pos=1
      for (let prev=n.previousElementSibling;prev;prev=prev.previousElementSibling)
        if (prev.localName===n.localName) pos++
      path.unshift(n.localName+':nth-of-type('+pos+')')
      if (path.length>10) return ''
    }
    return 'html > '+path.join(' > ')+qualifier
  }

  const links=new Set<string>()
  const defaultTarget=document.querySelector('base[target]')?.getAttribute('target') || '_self'
  // Prioritize explicitly marked controls, then UI states, then links. A table
  // containing thousands of links should not crowd out the menu above it.
  const seen=new Set<Element>()
  const queries=['[data-clicksweep-explore]', 'summary,[role="tab"],[aria-expanded="false"],[popovertarget]', 'a[href]']
  for (const query of queries) {
    let examined=0
    for (const el of root.querySelectorAll(query)) {
      if (++examined>1000 || output.length>=40) break
      if (seen.has(el)) continue
      seen.add(el)
      if (!(el instanceof HTMLElement) || el.closest(privateArea) || !visible(el) ||
          el.matches(':disabled,[disabled],[download],[ping],[formaction],[data-method],[data-turbo-method],[aria-expanded="true"],[aria-selected="true"],input,select,textarea,button[type="reset"],button[type="submit"]') ||
          el.parentElement?.closest(controls) || el.querySelector(controls) ||
          getComputedStyle(el).pointerEvents==='none') continue
      const label=(el.getAttribute('aria-labelledby')||'').trim().split(/\s+/).slice(0,8)
        .map(id=>id && document.getElementById(id)?.textContent?.slice(0,128)).join(' ')
      const signals=[label,el.id,el.getAttribute('aria-label'),el.getAttribute('title'),
        el.getAttribute('data-testid'),el.getAttribute('name'),el.getAttribute('href'),
        el.getAttribute('onclick'),el.textContent?.slice(0,256)].join(' ').toLowerCase()
      if (risk.test(signals.replace(/[^a-z]/g,'')) || /(?:^|[^a-z])pay(?:$|[^a-z])/.test(signals)) continue

      let kind:string, qualifier='', waitFor:string|undefined, href:string|undefined
      if (el instanceof HTMLAnchorElement) {
        const raw = el.getAttribute('href')?.trim()
        if (!raw || raw==='#' || raw.length>128 || !/^[a-zA-Z0-9./_:#-]+$/.test(raw) ||
            (el.getAttribute('target')||defaultTarget).toLowerCase()!=='_self' ||
            el.hasAttribute('onclick') || el.hasAttribute('attributionsrc')) continue
        let url:URL
        try { url=new URL(el.href) } catch { continue }
        if (url.protocol!==location.protocol || url.origin!==location.origin || url.host!==location.host ||
            url.search || url.username || url.password || url.href===location.href ||
            (url.protocol==='file:' && !/\.html?$/i.test(url.pathname)) ||
            /\.[a-z0-9]+$/i.test(url.pathname) && !/\.html?$/i.test(url.pathname)) continue
        if (links.has(url.href)) continue
        links.add(url.href)
        kind='Open link'
        qualifier='[href="'+raw+'"]'
        href=url.href
      } else if (el.matches('details:not([open]) > summary:first-of-type')) {
        kind='Open details'
      } else if (el.matches('[role="tab"]')) {
        kind='Select tab'
        qualifier='[role="tab"]'
      } else if (el.matches('button[aria-expanded="false"],[role="button"][aria-expanded="false"],button[popovertarget]')) {
        kind='Open panel'
        qualifier=el.hasAttribute('popovertarget')?'[popovertarget]':'[aria-expanded="false"]'
      } else if (el.matches('[data-clicksweep-explore]') && el.matches('button,[role="button"],[role="link"]')) {
        kind='Click marked control'
        qualifier='[data-clicksweep-explore]'
      } else continue

      const click=selector(el,qualifier)
      if (!click || click.length>260 || document.querySelector(click)!==el) continue
      const panel=el.getAttribute('aria-controls') || el.getAttribute('popovertarget')
      if (kind==='Open details') waitFor=click+':is(details[open] > summary)'
      else if (panel && short.test(panel) && unique('#'+panel) && !visible(document.getElementById(panel)!))
        waitFor='#'+panel
      else if (qualifier==='[aria-expanded="false"]') waitFor=click.replace('[aria-expanded="false"]','[aria-expanded="true"]')
      else if (kind==='Select tab' && el.getAttribute('aria-selected')==='false') waitFor=click+'[aria-selected="true"]'
      output.push({kind,click,waitFor,href})
    }
  }
  return output
}

/** Suggest at most eight independent actions for a trusted local test app.
 * Start each in a fresh context. Never assume JavaScript actions are read-only. */
export async function explore(page:Page, timeout:number):Promise<Journey[]> {
  if (!Number.isSafeInteger(timeout) || timeout<1 || timeout>2_147_483_647)
    throw new Error('Exploration requires a positive timeout in milliseconds.')
  const scope=new URL(page.url())
  const local=scope.protocol==='file:' ? !scope.hostname && /\.html?$/i.test(scope.pathname)
    : ['http:','https:'].includes(scope.protocol) && ['localhost','127.0.0.1','[::1]'].includes(scope.hostname)
  if (!local || scope.username || scope.password) throw new Error('Explore a local HTML file or loopback URL.')
  const candidates=await page.locator('html').evaluate(inspect,undefined,{timeout})
  if (page.url()!==scope.href) throw new Error('The page changed during exploration. Wait for it to settle.')
  const journeys:Journey[]=[]
  for (const {kind,click,waitFor,href} of candidates) {
    if (href && !inScope(href,scope)) continue
    const steps:Step[]=[{click}]
    if (waitFor) steps.push({waitFor})
    journeys.push(parseFlow({name:kind+' '+(journeys.length+1),steps}))
    if (journeys.length===8) break
  }
  return journeys
}
