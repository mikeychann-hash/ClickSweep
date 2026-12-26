import type { Report } from './scan.js'

// Generated tests contain only settings and dimensions. Targets and private
// flow values for custom scans must be supplied afresh by the developer.
export function recheck(report:Report) {
  const flags = ['--browser',report.engine,'--widths',report.samples.map(s=>s.width).join(','),
    '--height',String(report.height),'--timeout',String(report.timeout),
    '--wait',String(report.wait),'--fail-on','warning']
  if (!report.photos) flags.push('--no-shots')
  if (report.scheme==='dark') flags.push('--dark')
  if (report.fixed) flags.push('--fixed')
  return `// Run from the ClickSweep root with node --test path/to/recheck.test.mjs
// Replays each width in a new browser context. Only use a test backend.
import test from 'node:test'
import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'

test('ClickSweep regression check', () => {
  const target = ${report.demo ? "'demo'" : "process.env.CLICKSWEEP_TARGET"}
  assert.ok(target, 'Set CLICKSWEEP_TARGET to the original local URL or HTML file.')
  const flags = ${JSON.stringify(flags)}
  if (${report.customFlow}) {
    const flow = process.env.CLICKSWEEP_FLOW
    assert.ok(flow, 'Set CLICKSWEEP_FLOW to your original JSON flow file.')
    flags.push('--flow',flow)
  }
  if (process.env.CLICKSWEEP_OUT) flags.push('--out',process.env.CLICKSWEEP_OUT)
  if (target==='demo' && process.env.CLICKSWEEP_FIXED==='1' && !flags.includes('--fixed')) flags.push('--fixed')
  const run = spawnSync(process.execPath,['dist/cli.js',...flags,'--',target],{encoding:'utf8'})
  if (run.error) throw run.error
  assert.equal(run.status,0,run.stderr+run.stdout)
})
`
}
