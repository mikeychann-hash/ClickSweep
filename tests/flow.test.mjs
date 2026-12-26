import test from 'node:test'
import assert from 'node:assert/strict'
import { parseFlow, replay } from '../dist/flow.js'

const sample = () => ({
  name: 'Review order',
  steps: [
    { waitFor: '#form' },
    { value: '  blue\nblack ', fill: '#note' },
    { key: 'Control+Enter', press: '#note' },
    { check: '#terms' },
    { click: '#review' }
  ]
})

function pageMock(failOn) {
  const calls = []
  const page = {
    locator(selector) {
      const action = name => async (...args) => {
        calls.push([name, selector, ...args])
        if (name === failOn) throw new Error('Failed filling private text "blue"')
      }
      return Object.fromEntries(['click', 'waitFor', 'press', 'fill', 'check'].map(name => [name, action(name)]))
    }
  }
  return { page, calls }
}

test('flow preserves input values, trims labels and makes independent steps', () => {
  const input = sample()
  input.name = '  Review order '
  input.steps[0].waitFor = ' #form '
  const result = parseFlow(input)
  input.steps[1].value = 'changed'
  assert.deepEqual(result, sample())
})

test('flow accepts inclusive limits and empty text for clearing a field', () => {
  const flow = {
    name: 'n'.repeat(80),
    steps: [
      { fill: '#note', value: '' },
      { fill: 'a'.repeat(300), value: 'x'.repeat(4096) },
      ...Array(18).fill({ press: '#note', key: 'p'.repeat(64) })
    ]
  }
  assert.deepEqual(parseFlow(flow), flow)
})

test('flow rejects invalid shape, size, hidden fields, and unsafe display characters', () => {
  const input = sample()
  for (const invalid of [
    null, true, [], 'text', {}, { ...input, url: '/' }, { steps: input.steps },
    { ...input, name: ' ' }, { ...input, name: 3 }, { ...input, name: 'x'.repeat(81) },
    { ...input, name: 'review\norder' }, { ...input, name: '\u001b[31m' },
    { ...input, steps: [] }, { ...input, steps: {} }, { ...input, steps: Array(1) },
    { ...input, steps: Array(21).fill({ click: '#next' }) }, Object.create(input),
    Object.defineProperty(sample(), 'extra', { value: 'surprise' }),
    JSON.parse('{"name":"x","steps":[{"click":"#go"}],"__proto__":{}}')
  ]) assert.throws(() => parseFlow(invalid), /Flow/)
})

test('unknown, mixed, and incomplete steps produce indexed validation errors', () => {
  for (const invalid of [
    null, [], false, {}, { click: '' }, { click: ' ' }, { click: 9 },
    { click: 'x'.repeat(301) }, { check: '#go\u202e' }, { waitFor: 'x\r' },
    { click: '#go', press: '#input', key: 'Enter' }, { click: '#go', force: true },
    { fill: '#note' }, { value: 'blue' }, { fill: '#note', value: 3 },
    { fill: '#note', value: 'n'.repeat(4097) }, { press: '#note' },
    { press: '#note', key: ' ' }, { press: '#note', key: 'x'.repeat(65) },
    { evaluate: 'code' }, { constructor: 'foo' }
  ]) {
    assert.throws(() => parseFlow({ name: 'Demo', steps: [{ click: 'button' }, invalid] }), /Flow step 2/)
  }
})

test('replay sends only requested actions, in sequence, with per-step timeout', async () => {
  const { page, calls } = pageMock()
  await replay(page, sample(), 468)
  assert.deepEqual(calls, [
    ['waitFor', '#form', { state: 'visible', timeout: 468 }],
    ['fill', '#note', '  blue\nblack ', { timeout: 468 }],
    ['press', '#note', 'Control+Enter', { timeout: 468 }],
    ['check', '#terms', { timeout: 468 }],
    ['click', '#review', { timeout: 468 }]
  ])
})

test('replay reports step, action and target without leaking logs or continuing', async () => {
  const { page, calls } = pageMock('fill')
  await assert.rejects(replay(page, sample(), 250), error => {
    assert.match(error.message, /step 2.*fill.*#note/)
    assert.doesNotMatch(error.message, /blue|black|private/)
    assert.equal(error.cause, undefined)
    return true
  })
  assert.equal(calls.length, 2)
})

test('replay rejects malformed flows and invalid timeouts before acting', async () => {
  const { page, calls } = pageMock()
  for (const timeout of [0, -1, 0.5, NaN, Infinity, 2 ** 31]) {
    await assert.rejects(replay(page, sample(), timeout), /timeout/)
  }
  await assert.rejects(replay(page, { name: 'X', steps: [{ click: '#go' }, {}] }, 250), /step 2/)
  assert.equal(calls.length, 0)
})
