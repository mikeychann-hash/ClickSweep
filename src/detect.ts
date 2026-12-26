import type { Finding } from './types.js'

// Playwright serializes this function into the page. Keep it self-contained and
// read-only. In particular, testing a click must never activate a real control.
export function detect(): Finding[] {
  const errors: Finding[] = []
  const warnings: Finding[] = []
  const root = document.scrollingElement ?? document.documentElement
  const vw = root.clientWidth
  const vh = root.clientHeight
  const overflow = root.scrollWidth - vw
  const rtl = getComputedStyle(root).direction === 'rtl'
  const ignore = '[data-clicksweep-ignore]'
  const controls = 'button,a[href],input,select,textarea,summary,[role="button"],[role="link"],[role="checkbox"],[role="switch"],[role="radio"],[role="tab"]'
  const privateMarker = '[data-clicksweep-private],input[type=password]'
  const isPrivate = (el:Element) => !!el.closest(privateMarker)
  const inViewport = (r:DOMRect) => r.right > 0 && r.bottom > 0 && r.left < vw && r.top < vh

  function visible(el: Element) {
    return !el.closest(ignore + ',[inert]') &&
      el.checkVisibility({ checkOpacity: true, checkVisibilityCSS: true })
  }

  // Cache the positions of siblings together, instead of repeatedly walking
  // backwards through large lists for each finding near the end of the page.
  const positions = new WeakMap<Element,number>()
  function position(el:Element) {
    if (!positions.has(el)) {
      const counts=new Map<string, number>()
      for (const child of el.parentElement!.children) {
        const n=(counts.get(child.localName) ?? 0)+1
        counts.set(child.localName,n)
        positions.set(child,n)
      }
    }
    return positions.get(el)!
  }

  // Playwright's nth-match locator is a bounded fallback for extreme depth.
  // As with positional CSS selectors, replay depends on an unchanged DOM.
  let all:Map<Element,number>|undefined
  function byIndex(el:Element) {
    if (!all) all = new Map(Array.from(document.querySelectorAll('*'),(node,i)=>[node,i+1]))
    return ':nth-match(*, '+all.get(el)+')'
  }

  // Avoid reporting copy, form values, private IDs or long generated IDs.
  // Resolve each selector to just one element, including on pages with duplicate IDs.
  function selector(el: Element): string {
    const path: string[] = []
    const short = /^[a-zA-Z_][\w-]{0,47}$/
    for (let node: Element | null = el; node; node = node.parentElement) {
      if (!isPrivate(node)) {
        for (const attr of ['id', 'data-testid', 'data-test', 'data-cy']) {
          const value = node.getAttribute(attr)
          if (!value || !short.test(value) || /\d{7}/.test(value)) continue
          const key = attr === 'id' ? '#' + value : '[' + attr + '="' + value + '"]'
          if (document.querySelectorAll(key).length === 1) return [key, ...path].join(' > ')
        }
      }
      if (node.localName.length>40) return byIndex(el)
      const tag = CSS.escape(node.localName)
      path.unshift(node.parentElement ? tag + ':nth-of-type(' + position(node) + ')' : tag)
      if (path.join(' > ').length>224) return byIndex(el)
    }
    return path.join(' > ')
  }

  // Record geometry and a small set of layout properties only. Never collect
  // markup, text, URLs, arbitrary declarations or user input for diagnostics.
  function bounds(el:Element) {
    const {x,y,width,height}=el.getBoundingClientRect()
    return {x,y,width,height}
  }
  function explain(rule:Finding['rule'],el:Element,blocker?:Element,clipAxis?:'x'|'y') {
    switch(rule) {
      case 'blocked': {
        const cover=blocker!
        const position=getComputedStyle(cover).position
        const size=bounds(cover)
        const control=cover.matches(controls) || cover.querySelector(controls)
        const floating=position==='absolute'||position==='fixed'
        return {
          diagnosis:'The covering element ('+Math.round(size.width)+' × '+Math.round(size.height)+' px, position: '+position+') gets the click instead of the control underneath.',
          suggestion:control
            ? floating?'Give the covering control its own row. Try resetting its CSS to position: static; inset: auto; width: auto; height: auto. Then test both controls.'
              :'Put each control in its own grid cell, or let them wrap with flex-wrap: wrap on a shared flex container. Test both controls.'
            :'Move the layer away from the control. If it’s purely decorative, try pointer-events: none and test again.'
        }
      }
      case 'overflow': {
        const wide=el.getBoundingClientRect().width>vw
        return {
          diagnosis:wide?'The selected box is wider than the '+vw+' px layout viewport.':'The selected box or its content extends beyond the '+vw+' px layout viewport.',
          suggestion:wide?'Check whether a parent has a fixed width. Try box-sizing: border-box; max-inline-size: 100%; min-inline-size: 0.'
            :'Check margins and offsets. Use overflow-wrap: anywhere for long words, or min-width: 0 to let a flex or grid item shrink.'
        }
      }
      case 'clipped': {
        const style=getComputedStyle(el)
        const horizontal=clipAxis==='x'
        return {
          diagnosis:'Text extends beyond a box with '+(horizontal?'overflow-x: '+style.overflowX:'overflow-y: '+style.overflowY)+'.',
          suggestion:horizontal?'Give the text room to wrap. Try white-space: normal and overflow-wrap: anywhere.'
            :'If the text should stay visible, remove the height limit or set height: auto and max-height: none.'
        }
      }
      case 'name': return {
        diagnosis:'ClickSweep couldn’t find a label for this control.',
        suggestion:el.matches('input,select,textarea')?'Connect a visible <label for="field-id"> to a unique matching id on the field.'
          :'Provide visible text or set aria-label to the action name for an icon-only control. Verify the accessibility tree.'
      }
      case 'anchor': return {
        diagnosis:'The link points to an ID that isn’t on the page.',
        suggestion:'Match the href fragment to a unique id, for example href="#details" and id="details". Check capitalization and render timing.'
      }
      case 'image': return {
        diagnosis:'The browser finished loading the image, but its width is zero.',
        suggestion:'Check src and srcset. Open the image URL on the local server and make sure the browser can display it.'
      }
      case 'alt': return {
        diagnosis:'The image lacks an alt attribute and no ARIA name was detected.',
        suggestion:'Add alt text that conveys the image purpose. Use alt="" only for decorative images.'
      }
      case 'contrast': return {
        diagnosis:'The text needs more contrast against the background at this size and weight.',
        suggestion:'Adjust color or background-color and measure the result again.'
      }
    }
  }
  function add(el: Element, rule: Finding['rule'], title: string, detail: string, blocker?: Element,clipAxis?:'x'|'y') {
    const error = rule === 'image' || rule === 'blocked'
    const list = error ? errors : warnings
    if (list.length >= 100) return
    const finding:Finding={
      rule, severity: error ? 'error' : 'warning', title, detail, selector: selector(el),
      ...explain(rule,el,blocker,clipAxis), rect:bounds(el),
      ...(blocker && { blocker:selector(blocker),blockerRect:bounds(blocker) })
    }
    list.push(finding)
    return finding
  }

  const modals = Array.from(document.querySelectorAll(
    'dialog:modal,[role="dialog"][aria-modal="true"],[role="alertdialog"][aria-modal="true"]'
  )).filter(visible)

  function checkClicks(el: HTMLElement) {
    if (el.closest(':disabled,[aria-disabled="true"],[aria-hidden="true"]') ||
        getComputedStyle(el).pointerEvents === 'none' ||
        (modals.length && !modals.some(dialog => dialog.contains(el)))) return

    // Probe the center first, then the edges of each visible inline fragment.
    // Using the hit stack skips points outside a rounded corner or scroll clip.
    const hits = new Map<Element, number>()
    let samples = 0
    for (const box of el.getClientRects()) {
      const left = Math.max(box.left, 0), right = Math.min(box.right, vw)
      const top = Math.max(box.top, 0), bottom = Math.min(box.bottom, vh)
      if (right - left < 2 || bottom - top < 2) continue
      for (const fx of [0.5, 0.1, 0.9]) for (const fy of [0.5, 0.15, 0.85]) {
        const stack = document.elementsFromPoint(left + (right - left) * fx, top + (bottom - top) * fy)
        const hit = stack[0]
        if (!hit || !stack.includes(el)) continue
        if (el.contains(hit) || hit.contains(el) || hit.closest('label')?.control === el || hit.closest(ignore)) return
        const obstruction = hit.closest(controls) ?? hit
        hits.set(obstruction, (hits.get(obstruction) ?? 0) + 1)
        samples++
      }
    }
    if (!samples) return
    const [obstruction, count] = [...hits].sort((a, b) => b[1] - a[1])[0]
    const kind = el.matches('button,[role="button"]') ? 'Button' : el.matches('a,[role="link"]') ? 'Link' : 'Control'
    const detail = count === samples
      ? 'The covering element intercepts all ' + samples + ' sampled points.'
      : 'All sampled points are covered. The main obstruction intercepts ' + count + ' of ' + samples + '.'
    add(el, 'blocked', kind + ' is blocked', detail, obstruction)
  }

  function ariaName(el: HTMLElement): boolean {
    if (el.getAttribute('aria-label')?.trim()) return true
    const ids = el.getAttribute('aria-labelledby')?.trim().split(/\s+/)
    return !!ids?.some(id => document.getElementById(id)?.textContent?.trim())
  }

  // Conservative missing-name check, not a full accessible-name computation.
  function hasName(el: HTMLElement): boolean {
    if (ariaName(el) || ['title', 'alt', 'placeholder'].some(a => el.getAttribute(a)?.trim())) return true
    if (el instanceof HTMLInputElement || el instanceof HTMLTextAreaElement || el instanceof HTMLSelectElement) {
      if (Array.from(el.labels ?? []).some(label => label.textContent?.trim())) return true
      return el instanceof HTMLInputElement &&
        (['submit','reset'].includes(el.type) || (el.type === 'button' && !!el.value.trim()))
    }
    if (!el.querySelector('[aria-hidden=true],[hidden],script,style')) {
      return !!el.textContent?.trim() || !!el.querySelector('img[alt]:not([alt=""]),[aria-label]:not([aria-label=""])')
    }
    const walk=document.createTreeWalker(el,NodeFilter.SHOW_TEXT|NodeFilter.SHOW_ELEMENT,{
      acceptNode(node) {
        if (!(node instanceof Element)) return node.textContent?.trim()?NodeFilter.FILTER_ACCEPT:NodeFilter.FILTER_SKIP
        if (node.matches('[aria-hidden=true],[hidden],script,style')) return NodeFilter.FILTER_REJECT
        return node.getAttribute('alt')?.trim() || node.getAttribute('aria-label')?.trim()
          ? NodeFilter.FILTER_ACCEPT : NodeFilter.FILTER_SKIP
      }
    })
    return !!walk.nextNode()
  }

  let anchors:Set<string>|undefined
  function checkAnchor(el: HTMLAnchorElement) {
    const href = el.getAttribute('href')
    if (!href?.startsWith('#') || href.length < 2 || /^#(?:!|\/|top$|:~:)/i.test(href) ||
        el.matches('[role="button"],[onclick],[download],[aria-controls]') ||
        el.href.split('#')[0] !== location.href.split('#')[0]) return
    let id = href.slice(1).split(':~:')[0]
    try { id = decodeURIComponent(id) } catch { /* Try the literal ID. */ }
    if (document.getElementById(id)) return
    anchors ??= new Set(Array.from(document.anchors,a=>a.name))
    if (!anchors.has(id))
      add(el, 'anchor', 'Missing link target', 'No matching ID or named anchor was found in this document.')
  }

  function checkText(el: HTMLElement, box: DOMRect) {
    if (el.matches('input,textarea,select,option') || el.closest('[aria-hidden="true"]')) return
    const style = getComputedStyle(el)
    if (style.textOverflow === 'ellipsis' || (style.webkitLineClamp && style.webkitLineClamp !== 'none') ||
        style.transform !== 'none') return
    const dx = el.scrollWidth - el.clientWidth
    const dy = el.scrollHeight - el.clientHeight
    const clipX = dx > 1 && ['hidden','clip'].includes(style.overflowX)
    const clipY = dy > 1 && ['hidden','clip'].includes(style.overflowY)
    if (!clipX && !clipY) return

    // Oversized decorations alone do not imply clipped text. Require actual
    // text beyond the padding box, and avoid intentional line clamps above.
    const left = box.left + el.clientLeft, top = box.top + el.clientTop
    const range = document.createRange()
    for (const child of el.childNodes) {
      if (child.nodeType !== Node.TEXT_NODE) {
        if (!(child instanceof HTMLElement) || !visible(child) || child.closest('[aria-hidden="true"]')) continue
        const inline = getComputedStyle(child)
        if (inline.display !== 'inline' || inline.position !== 'static') continue
      }
      if (!child.textContent?.trim()) continue
      range.selectNodeContents(child)
      for (const r of range.getClientRects()) {
        const horizontal = clipX && (r.left < left - 1 || r.right > left + el.clientWidth + 1)
        const vertical = clipY && (r.top < top - 1 || r.bottom > top + el.clientHeight + 1)
        if (horizontal || vertical) {
          const amount = horizontal ? dx + ' px wider' : dy + ' px taller'
          add(el, 'clipped', 'Text may be clipped', 'Text crosses the visible edge. Content is ' + amount + ' than its box.',undefined,horizontal?'x':'y')
          return
        }
      }
    }
  }

  // WCAG AA contrast on sRGB text. Complex painting (gradients, masks,
  // shadows, group opacity, blending) needs pixel-level review, so abstain.
  type Color = [number,number,number,number]
  const forcedColors = matchMedia('(forced-colors: active)').matches
  const scheme = getComputedStyle(document.documentElement).colorScheme
  const knownCanvas = !scheme.includes('dark') ||
    (scheme.includes('light') && matchMedia('(prefers-color-scheme: light)').matches)
  function rgb(raw:string):Color|undefined {
    const match=/^rgba?\((\d+),\s*(\d+),\s*(\d+)(?:,\s*([\d.]+))?\)$/.exec(raw)
    if (!match) return
    return [Number(match[1]), Number(match[2]), Number(match[3]), Number(match[4]??1)]
  }
  function over(fg:Color,bg:Color):Color {
    const a=fg[3], b=(1-a)*bg[3], opacity=a+b
    if (!opacity) return [0,0,0,0]
    return [(fg[0]*a+bg[0]*b)/opacity,(fg[1]*a+bg[1]*b)/opacity,(fg[2]*a+bg[2]*b)/opacity,opacity]
  }
  function luminance(color:Color) {
    const linear=(channel:number)=>{
      const s=channel/255
      return s<=0.04045?s/12.92:((s+0.055)/1.055)**2.4
    }
    return 0.2126*linear(color[0])+0.7152*linear(color[1])+0.0722*linear(color[2])
  }
  function checkContrast(el:HTMLElement) {
    if (forcedColors || warnings.length>=100 || el.matches('input,select,textarea,option') ||
        el.closest(':disabled,[aria-disabled="true"],[aria-hidden="true"]')) return
    const text=Array.from(el.childNodes).filter(node=>node.nodeType===Node.TEXT_NODE && node.textContent?.trim())
    if (!text.length) return
    const style=getComputedStyle(el)
    if (style.textShadow!=='none' || parseFloat(style.webkitTextStrokeWidth)>0) return
    const fg=rgb(style.webkitTextFillColor || style.color)
    if (!fg || !fg[3]) return
    let bg:Color=[0,0,0,0]
    let solid:Element|undefined
    for (let node:Element|null=el;node;node=node.parentElement) {
      const s=node===el?style:getComputedStyle(node)
      if (s.opacity!=='1' || s.filter!=='none' || s.mixBlendMode!=='normal' ||
          (s.maskImage && s.maskImage!=='none') || s.transform!=='none') return
      if (solid || s.display==='contents') continue
      if (s.backgroundImage!=='none' || s.backgroundClip==='text' || s.boxShadow.includes('inset')) return
      const color=rgb(s.backgroundColor)
      if (!color) return
      bg=over(bg,color)
      if (bg[3]===1) solid=node
    }
    if (!solid) {
      if (!knownCanvas) return
      bg=over(bg,[255,255,255,1])
    }
    const l1=luminance(over(fg,bg)), l2=luminance(bg)
    const ratio=(Math.max(l1,l2)+0.05)/(Math.min(l1,l2)+0.05)
    const size=parseFloat(style.fontSize)
    const large=size>=24 || (size>=18.6666 && Number(style.fontWeight)>=700)
    const min=large?3:4.5
    if (!(ratio<min)) return
    // Ensure we can see the text and that an unrelated layer isn't supplying
    // the actual background. Do this extra work only for failing candidates.
    const range=document.createRange()
    for (const node of text) {
      range.selectNodeContents(node)
      for (const r of range.getClientRects()) {
        if (r.width<1 || r.height<1 || !inViewport(r)) continue
        const x=(Math.max(r.left,0)+Math.min(r.right,vw))/2
        const y=(Math.max(r.top,0)+Math.min(r.bottom,vh))/2
        const stack=document.elementsFromPoint(x,y)
        if (stack[0]!==el) continue
        for (const layer of stack) {
          if (!layer.contains(el)) return
          if (layer===solid) break
        }
        // Never round a borderline failure up to a passing ratio.
        const measured=(Math.floor(ratio*100)/100).toFixed(2)
        const finding=add(el,'contrast','Low text contrast',
          'Contrast is '+measured+':1. WCAG AA requires '+min+':1 for '+(large?'large':'regular')+' text.')
        if(finding) {
          const black=(l2+0.05)/0.05, white=1.05/(l2+0.05)
          finding.suggestion='Try color: '+(black>white?'#000':'#fff')+' on this background (estimated '+Math.max(black,white).toFixed(2)+':1). Check text fill overrides and both color schemes.'
        }
        return
      }
    }
  }

  let widest: Element | undefined
  let excess = 1
  for (const el of document.querySelectorAll('body,body *')) {
    if (!(el instanceof HTMLElement) || !visible(el)) continue
    const box = el.getBoundingClientRect()
    // Only flag horizontal overflow when the document itself can scroll.
    // A local carousel or horizontal scroller is not page-level overflow.
    if (overflow > 1 && box.width > 0) {
      let edge = rtl ? -(box.left + scrollX) : box.right + scrollX - vw
      if (el.scrollWidth > el.clientWidth && getComputedStyle(el).overflowX === 'visible' &&
          Array.from(el.childNodes).some(node => node.nodeType === Node.TEXT_NODE && node.textContent?.trim()))
        edge += el.scrollWidth - el.clientWidth
      if (edge > excess && edge <= overflow + 1 && getComputedStyle(el).position !== 'fixed') {
        widest = el
        excess = edge
      }
    }
    if (box.width < 2 || box.height < 2) continue
    const onScreen=inViewport(box)
    if (el.matches(controls)) {
      if (onScreen) checkClicks(el)
      if (warnings.length<100 && !el.closest('[aria-hidden="true"]') && !hasName(el))
        add(el, 'name', 'Control has no clear name', 'Provide visible text, a label or an accessible name for the control.')
    }
    if (el instanceof HTMLAnchorElement && warnings.length<100) checkAnchor(el)
    if (el instanceof HTMLImageElement) {
      if (el.complete && !el.naturalWidth && (el.currentSrc || el.getAttribute('src') || el.getAttribute('srcset')))
        add(el, 'image', 'Image failed to load', 'The browser finished loading the image but found no usable pixels.')
      else if (!el.hasAttribute('alt') && !el.closest('[aria-hidden=true]') &&
               !el.matches('[role=none],[role=presentation]') && !ariaName(el))
        add(el, 'alt', 'Image has no text alternative', 'Add descriptive alt text or set alt="" for a decorative image.')
    }
    if (warnings.length<100 && (el.scrollWidth - el.clientWidth > 1 || el.scrollHeight - el.clientHeight > 1)) checkText(el, box)
    if (onScreen) checkContrast(el)

    if (errors.length === 100) break
  }
  if (widest)
    add(widest, 'overflow', 'Page scrolls sideways', 'The document is ' + overflow + ' px wider than the viewport.')
  return errors.concat(warnings).slice(0, 100)
}
