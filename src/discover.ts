// Runs in the first inspected page. Only read browser-parsed CSS media rules.
// Width hints do not imply that all pixels between them have been tested.
export function mediaWidths() {
  let unreadable = 0
  const candidates = new Set<number>()
  const seen = new Set<CSSStyleSheet>()
  const add = (w:number) => { if (w>=240 && w<=2560) candidates.add(w) }

  function media(condition:string) {
    for (const clause of condition.split(',')) {
      // Each media feature has its own parentheses (including range syntax).
      const points:number[]=[]
      for (const [,feature] of clause.matchAll(/\(([^()]*)\)/g)) {
        if (!/(?:^|[\s<>=])(?:(?:min|max)-)?width\b/i.test(feature.trim())) continue
        for (const [,value,unit] of feature.matchAll(/(\d*\.?\d+)\s*(px|rem|em)\b/gi)) {
          const px=Number(value)*(unit.toLowerCase()==='px'?1:16)
          points.push(px)
          for (let x=Math.floor(px)-1; x<=Math.ceil(px)+1 && x<=2560; x++) add(x)
        }
      }
      if (points.length===2) {
        const lo=Math.floor(Math.min(...points)), hi=Math.ceil(Math.max(...points))
        if (hi-lo<=12 && lo>=239 && hi<=2561) for (let x=lo;x<=hi;x++) add(x)
      }
    }
  }
  function walk(owner:CSSStyleSheet|CSSGroupingRule) {
    if (owner instanceof CSSStyleSheet) {
      if (seen.has(owner) || owner.disabled) return
      seen.add(owner)
      media(owner.media.mediaText)
    }
    let rules:CSSRuleList
    try { rules=owner.cssRules } catch { unreadable++; return }
    for (const rule of rules) {
      if (rule instanceof CSSMediaRule) media(rule.conditionText)
      if (rule instanceof CSSGroupingRule) walk(rule)
      if (rule instanceof CSSImportRule) {
        media(rule.media.mediaText)
        if (rule.styleSheet) walk(rule.styleSheet)
      }
    }
  }
  for (const sheet of [...document.styleSheets,...document.adoptedStyleSheets]) walk(sheet)
  return { widths:[...candidates].sort((a,b)=>a-b), unreadable }
}

export function expandWidths(base:number[], found:number[]) {
  const extra = found.filter(w=>!base.includes(w))
  const slots = 80-base.length
  // Keep all explicit widths and distribute remaining slots across the CSS hints.
  const selected = extra.length<=slots ? extra
    : Array.from({length:slots},(_,i)=>extra[Math.floor((i+0.5)*extra.length/slots)])
  return { widths:[...base,...selected].sort((a,b)=>a-b), omitted:extra.length-selected.length }
}
