import type { Page } from 'playwright'

export type Step =
  | { click: string }
  | { waitFor: string }
  | { fill: string; value: string }
  | { press: string; key: string }
  | { check: string }

export type Flow = { name: string; steps: Step[] }

function record(input: unknown, label: string): Record<string, unknown> {
  if (typeof input !== 'object' || !input || Array.isArray(input) ||
      ![null, Object.prototype].includes(Object.getPrototypeOf(input)) ||
      !Reflect.ownKeys(input).every(key => {
        const field = Object.getOwnPropertyDescriptor(input, key)
        return typeof key === 'string' && field?.enumerable && 'value' in field
      })) {
    throw new Error(`${label} must be a JSON object.`)
  }
  return input as Record<string, unknown>
}

function exact(input: Record<string, unknown>, ...keys: string[]): boolean {
  return Object.keys(input).length === keys.length && keys.every(key => Object.hasOwn(input, key))
}

function text(value: unknown, label: string, max: number): string {
  // These fields may be shown in terminal output. Keep them on one line.
  if (typeof value !== 'string' || value.length > max || !value.trim() ||
      /[\p{Cc}\p{Bidi_Control}\u2028\u2029]/u.test(value)) {
    throw new Error(`${label} must be a nonempty single line of up to ${max} characters.`)
  }
  return value.trim()
}

function parseStep(input: unknown, index: number): Step {
  const label = `Flow step ${index + 1}`
  const step = record(input, label)
  const selector = (value: unknown) => text(value, `${label} selector`, 300)
  if (exact(step, 'click')) return { click: selector(step.click) }
  if (exact(step, 'waitFor')) return { waitFor: selector(step.waitFor) }
  if (exact(step, 'check')) return { check: selector(step.check) }
  if (exact(step, 'press', 'key')) {
    return { press: selector(step.press), key: text(step.key, `${label} key`, 64) }
  }
  if (exact(step, 'fill', 'value')) {
    if (typeof step.value !== 'string' || step.value.length > 4096) {
      throw new Error(`${label} fill value must be a string of up to 4096 characters.`)
    }
    return { fill: selector(step.fill), value: step.value }
  }
  throw new Error(`${label} requires exactly one action (click, waitFor, check, fill with value, or press with key) and no other fields.`)
}

export function parseFlow(input: unknown): Flow {
  const flow = record(input, 'Flow')
  if (!exact(flow, 'name', 'steps')) throw new Error('Flow requires only name and steps.')
  const name = text(flow.name, 'Flow name', 80)
  if (!Array.isArray(flow.steps) || flow.steps.length < 1 || flow.steps.length > 20) {
    throw new Error('Flow requires 1–20 steps.')
  }
  return { name, steps: Array.from(flow.steps, parseStep) }
}

export async function replay(page: Page, flow: Flow, timeout: number): Promise<void> {
  if (!Number.isInteger(timeout) || timeout < 1 || timeout > 2_147_483_647) {
    throw new Error('Flow timeout must be a positive whole number of milliseconds within the timer limit.')
  }
  // Validate the entire flow before letting even the first action run.
  const { steps } = parseFlow(flow)
  for (const [index, step] of steps.entries()) {
    const [action, selector] =
      'click' in step ? ['click', step.click] :
      'waitFor' in step ? ['waitFor', step.waitFor] :
      'fill' in step ? ['fill', step.fill] :
      'press' in step ? ['press', step.press] :
      ['check', step.check]
    try {
      const target = page.locator(selector)
      if ('click' in step) await target.click({ timeout })
      else if ('waitFor' in step) await target.waitFor({ state: 'visible', timeout })
      else if ('fill' in step) await target.fill(step.value, { timeout })
      else if ('press' in step) await target.press(step.key, { timeout })
      else await target.check({ timeout })
    } catch {
      // Playwright errors can include entered text and page content.
      throw new Error(`Flow step ${index + 1} failed (${action} ${JSON.stringify(selector)}). Check the selector and page state.`)
    }
  }
}
