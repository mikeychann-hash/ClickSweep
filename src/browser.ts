import { existsSync, realpathSync } from 'node:fs'
import { dirname, isAbsolute, join, relative } from 'node:path'
import { fileURLToPath } from 'node:url'
import { chromium, firefox, webkit, type Browser, type BrowserContext } from 'playwright'

// Use a local browser. Never download or change a profile during a scan.
export type Engine = 'chromium' | 'firefox' | 'webkit'
export const engines:Engine[] = ['chromium','firefox','webkit']
export async function launch(engine:Engine='chromium',headed=false):Promise<Browser> {
  const headless = !headed
  if (engine==='firefox' || engine==='webkit') {
    // Playwright's Linux WebKit archive ships separate WPE (headless) and GTK builds.
    // The bundled WPE executable can run even on hosts without GTK 4.
    const executablePath = engine==='webkit' && process.platform==='linux' && headless
      ? webkit.executablePath() : undefined
    try { return await ({firefox,webkit})[engine].launch({headless,executablePath}) }
    catch { throw new Error('Could not launch '+engine+'. Check system dependencies and run "node node_modules/playwright/cli.js install '+engine+'".') }
  }
  if(engine!=='chromium') throw new Error('Unknown browser engine.')
  const explicit = process.env.CLICKSWEEP_BROWSER
  if (explicit) {
    try { return await chromium.launch({headless,executablePath:explicit}) }
    catch { throw new Error('Could not start CLICKSWEEP_BROWSER. Set it to a working Chromium executable.') }
  }
  const candidates = process.platform === 'win32'
    ? [process.env['ProgramFiles(x86)'],process.env.ProgramFiles,process.env.LOCALAPPDATA]
        .filter((root):root is string=>!!root)
        .flatMap(root=>['Microsoft/Edge/Application/msedge.exe','Google/Chrome/Application/chrome.exe']
          .map(suffix=>join(root,suffix)))
    : process.platform === 'darwin'
    ? ['/Applications/Google Chrome.app/Contents/MacOS/Google Chrome','/Applications/Microsoft Edge.app/Contents/MacOS/Microsoft Edge']
    : ['/usr/bin/chromium','/usr/bin/google-chrome','/usr/bin/chromium-browser']
  try { return await chromium.launch({headless}) } catch { /* try system browsers */ }
  for (const executablePath of candidates.filter(p=>existsSync(p))) {
    try { return await chromium.launch({headless,executablePath}) } catch { /* try the next candidate */ }
  }
  throw new Error('No working Chromium browser found. Run "npx playwright install chromium" or set CLICKSWEEP_BROWSER to your Edge or Chrome executable.')
}

export function inScope(raw:string, target:URL) {
  try {
    const u = new URL(raw)
    if (u.protocol === 'data:' || u.protocol === 'blob:' || raw === 'about:blank') return true
    if (target.protocol !== 'file:') {
      if (u.protocol === 'ws:') u.protocol = 'http:'
      if (u.protocol === 'wss:') u.protocol = 'https:'
      return u.origin === target.origin
    }
    if (u.protocol !== 'file:') return false
    const base = dirname(fileURLToPath(target))
    const diff = relative(base, realpathSync(fileURLToPath(u)))
    return !isAbsolute(diff) && diff !== '..' && !diff.startsWith('../') && !diff.startsWith('..\\')
  } catch { return false }
}

export async function routeLocal(context:BrowserContext, url:string) {
  const target = new URL(url)
  const stats = {skipped:0}
  await context.route('**/*',async route=>{
    if (inScope(route.request().url(), target)) return route.continue()
    stats.skipped++
    return route.abort()
  })
  await context.routeWebSocket('**/*',socket=>{
    if (inScope(socket.url(), target)) socket.connectToServer()
    else { stats.skipped++; void socket.close() }
  })
  return stats
}
