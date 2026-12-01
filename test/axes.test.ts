import assert from 'node:assert/strict'
import { test } from 'node:test'
import { applyAxisMoves, axisOnModel, AXIS_DEFS, AXIS_KEYS, DEFAULT_DEVICE_MODEL, defaultAxisConfig, defaultAxisStates, DEVICE_MODELS, effectiveSpm, modelAxisConfig, sanitizeAxisConfig, sanitizeDeviceModel } from '../src/axes.ts'

const lim = { on: true, maxSpm: 60, minDepth: 20, maxDepth: 80 }

/** A config where only twist is switched on, with the limits above. */
const cfg = () => ({ ...defaultAxisConfig(), twist: { ...lim } })

test('an axis that is off ignores moves', () => {
  const prev = defaultAxisStates()
  const { states, changed } = applyAxisMoves(prev, [{ kind: 'axis', axis: 'roll', spm: 20, depth: 40 }], cfg())
  assert.deepEqual(states, prev)
  assert.deepEqual(changed, [])
})

test('pattern moves are ignored', () => {
  const { changed } = applyAxisMoves(defaultAxisStates(), [{ kind: 'pattern', name: 'circle' }], cfg())
  assert.deepEqual(changed, [])
})

test('speed above the limit is clamped, below zero too', () => {
  const up = applyAxisMoves(defaultAxisStates(), [{ kind: 'axis', axis: 'twist', spm: 500 }], cfg())
  assert.equal(up.states.twist.spm, 60)
  assert.deepEqual(up.changed, ['twist'])
  const down = applyAxisMoves(up.states, [{ kind: 'axis', axis: 'twist', spm: -5 }], cfg())
  assert.equal(down.states.twist.spm, 0)
})

test('depth below min and above max is clamped', () => {
  const low = applyAxisMoves(defaultAxisStates(), [{ kind: 'axis', axis: 'twist', depth: 5 }], cfg())
  assert.equal(low.states.twist.depth, 20)
  const high = applyAxisMoves(low.states, [{ kind: 'axis', axis: 'twist', depth: 100 }], cfg())
  assert.equal(high.states.twist.depth, 80)
})

test('ratio follows the stroke speed and is clamped by maxSpm', () => {
  const { states } = applyAxisMoves(defaultAxisStates(), [{ kind: 'axis', axis: 'twist', ratio: 0.5 }], cfg())
  assert.equal(states.twist.ratio, 0.5)
  assert.equal(effectiveSpm(states.twist, 40, lim), 20)
  assert.equal(effectiveSpm(states.twist, 60, lim), 30)
  // 0.5 * 200 = 100, over the limit of 60
  assert.equal(effectiveSpm(states.twist, 200, lim), 60)
  const wild = applyAxisMoves(states, [{ kind: 'axis', axis: 'twist', ratio: 9 }], cfg())
  assert.equal(wild.states.twist.ratio, 4)
})

test('a plain speed clears the ratio, a ratio keeps the speed', () => {
  const a = applyAxisMoves(defaultAxisStates(), [{ kind: 'axis', axis: 'twist', ratio: 1 }, { kind: 'axis', axis: 'twist', spm: 30 }], cfg())
  assert.equal(a.states.twist.ratio, null)
  assert.equal(a.states.twist.spm, 30)
  const b = applyAxisMoves(a.states, [{ kind: 'axis', axis: 'twist', ratio: 2 }], cfg())
  assert.equal(b.states.twist.spm, 30)
  assert.equal(b.states.twist.ratio, 2)
})

test('effectiveSpm: plain speed is limited and rounded to one decimal', () => {
  const s = { ...defaultAxisStates().twist, spm: 100 }
  assert.equal(effectiveSpm(s, 50, lim), 60)
  assert.equal(effectiveSpm({ ...s, spm: 12.34 }, 50, lim), 12.3)
  assert.equal(effectiveSpm({ ...s, ratio: 1 / 3 }, 50, lim), 16.7)
})

test('effectiveSpm: anything that is not a finite number means still', () => {
  const ratio = { ...defaultAxisStates().twist, ratio: 0.5 }
  assert.equal(effectiveSpm(ratio, Number.NaN, lim), 0)
  assert.equal(effectiveSpm(ratio, Number.POSITIVE_INFINITY, lim), 0)
  assert.equal(effectiveSpm({ ...ratio, ratio: 0 }, Number.POSITIVE_INFINITY, lim), 0)
  assert.equal(effectiveSpm({ ...ratio, ratio: Number.NaN }, 40, lim), 0)
  assert.equal(effectiveSpm({ ...defaultAxisStates().twist, spm: Number.NaN }, 40, lim), 0)
  assert.equal(effectiveSpm({ ...defaultAxisStates().twist, spm: 20 }, 40, { ...lim, maxSpm: Number.NaN }), 0)
  assert.equal(effectiveSpm({ ...defaultAxisStates().twist, spm: 20 }, 40, { ...lim, maxSpm: Number.POSITIVE_INFINITY }), 0)
})

test('stroke speed 0 gives effective speed 0 for a ratio axis', () => {
  assert.equal(effectiveSpm({ ...defaultAxisStates().twist, spm: 40, ratio: 2 }, 0, lim), 0)
})

test('pos keeps the swing inside the range', () => {
  const c = { ...defaultAxisConfig(), sway: { ...lim, minDepth: 0, maxDepth: 100 } }
  const top = applyAxisMoves(defaultAxisStates(), [{ kind: 'axis', axis: 'sway', depth: 40, pos: 100 }], c)
  assert.equal(top.states.sway.pos, 80)
  const bottom = applyAxisMoves(top.states, [{ kind: 'axis', axis: 'sway', pos: -10 }], c)
  assert.equal(bottom.states.sway.pos, 20)
  // a wider swing alone pushes the middle back in
  const wide = applyAxisMoves(top.states, [{ kind: 'axis', axis: 'sway', depth: 100 }], c)
  assert.equal(wide.states.sway.pos, 50)
})

test('still stops an axis', () => {
  const run = applyAxisMoves(defaultAxisStates(), [{ kind: 'axis', axis: 'twist', ratio: 1 }], cfg())
  const { states, changed } = applyAxisMoves(run.states, [{ kind: 'axis', axis: 'twist', still: true }], cfg())
  assert.equal(states.twist.spm, 0)
  assert.equal(states.twist.ratio, null)
  assert.equal(effectiveSpm(states.twist, 40, lim), 0)
  assert.deepEqual(changed, ['twist'])
})

test('phase wraps', () => {
  const at = (phase: number) => applyAxisMoves(defaultAxisStates(), [{ kind: 'axis', axis: 'twist', phase }], cfg()).states.twist.phase
  assert.equal(at(25), 25)
  assert.equal(at(100), 0)
  assert.equal(at(125), 25)
  assert.equal(at(-25), 75)
  assert.equal(at(-100), 0)
})

test('shape is taken as given, and changed lists each axis once', () => {
  const c = { ...cfg(), pitch: { ...lim } }
  const { states, changed } = applyAxisMoves(defaultAxisStates(), [
    { kind: 'axis', axis: 'twist', shape: 'pulse' },
    { kind: 'axis', axis: 'pitch', spm: 10 },
    { kind: 'axis', axis: 'twist', spm: 10 },
  ], c)
  assert.equal(states.twist.shape, 'pulse')
  assert.deepEqual(changed, ['twist', 'pitch'])
})

test('a move that changes nothing reports no change', () => {
  const { changed } = applyAxisMoves(defaultAxisStates(), [{ kind: 'axis', axis: 'twist', still: true }], cfg())
  assert.deepEqual(changed, [])
})

test('non-finite numbers in a move are ignored', () => {
  const prev = defaultAxisStates()
  const { states, changed } = applyAxisMoves(prev, [{ kind: 'axis', axis: 'twist', spm: Number.NaN, depth: Number.POSITIVE_INFINITY, pos: Number.NaN, phase: Number.NaN, ratio: Number.NaN }], cfg())
  assert.deepEqual(states, prev)
  assert.deepEqual(changed, [])
})

test('prev is not mutated', () => {
  const prev = defaultAxisStates()
  const copy = structuredClone(prev)
  const { states } = applyAxisMoves(prev, [{ kind: 'axis', axis: 'twist', spm: 20, depth: 60, pos: 70, phase: 10 }], cfg())
  assert.deepEqual(prev, copy)
  assert.notEqual(states.twist, prev.twist)
  assert.equal(states.roll, prev.roll)
})

test('sanitizeAxisConfig repairs garbage', () => {
  const def = defaultAxisConfig()
  for (const raw of [null, undefined, 42, 'x', true])
    assert.deepEqual(sanitizeAxisConfig(raw), def)
  const out = sanitizeAxisConfig({
    twist: { on: 'yes', maxSpm: 'fast', minDepth: Number.NaN, maxDepth: null },
    roll: 'nope',
    pitch: { on: 1, maxSpm: 9999, minDepth: -50, maxDepth: 500 },
    surge: { on: true, maxSpm: -3 },
    bogus: { on: true },
  })
  assert.deepEqual(out.twist, def.twist)
  assert.deepEqual(out.roll, def.roll)
  assert.deepEqual(out.pitch, { on: false, maxSpm: 200, minDepth: 0, maxDepth: 100 })
  assert.deepEqual(out.surge, { on: true, maxSpm: 0, minDepth: 10, maxDepth: 50 })
  assert.deepEqual(Object.keys(out), Object.keys(def))
})

test('sanitizeAxisConfig keeps valid values and swaps min and max', () => {
  const good = { on: true, maxSpm: 45, minDepth: 15, maxDepth: 70 }
  assert.deepEqual(sanitizeAxisConfig({ sway: good }).sway, good)
  assert.deepEqual(
    sanitizeAxisConfig({ sway: { ...good, minDepth: 70, maxDepth: 15 } }).sway,
    good,
  )
})

test('a move that sets no depth still pulls the default swing inside the limits', () => {
  const cfg = defaultAxisConfig()
  cfg.roll = { on: true, maxSpm: 30, minDepth: 40, maxDepth: 60 }
  const low = applyAxisMoves(defaultAxisStates(), [{ kind: 'axis', axis: 'roll', ratio: 1 }], cfg)
  assert.equal(low.states.roll.depth, 40)
  cfg.roll = { on: true, maxSpm: 30, minDepth: 0, maxDepth: 20 }
  const high = applyAxisMoves(defaultAxisStates(), [{ kind: 'axis', axis: 'roll', spm: 10 }], cfg)
  assert.equal(high.states.roll.depth, 20)
})

test('the OSR2 lacks exactly surge and sway, the SR6 has every axis', () => {
  assert.deepEqual(AXIS_DEFS.filter(d => d.sr6Only).map(d => d.key), ['surge', 'sway'])
  assert.deepEqual(AXIS_KEYS.filter(k => axisOnModel(k, 'OSR2')), ['twist', 'roll', 'pitch'])
  assert.deepEqual(AXIS_KEYS.filter(k => axisOnModel(k, 'SR6')), [...AXIS_KEYS])
  assert.deepEqual(DEVICE_MODELS, ['OSR2', 'SR6'])
  assert.equal(DEFAULT_DEVICE_MODEL, 'SR6')
})

test('only OSR2 is read as OSR2, anything else is the SR6', () => {
  assert.equal(sanitizeDeviceModel('OSR2'), 'OSR2')
  assert.equal(sanitizeDeviceModel('SR6'), 'SR6')
  for (const junk of [undefined, null, 'osr2', 'SR5', '', 2, {}, ['OSR2']])
    assert.equal(sanitizeDeviceModel(junk), 'SR6', JSON.stringify(junk))
})

test('the OSR2 config has surge and sway off in a copy and keeps every limit', () => {
  const all = Object.fromEntries(AXIS_KEYS.map(k => [k, { ...lim }])) as ReturnType<typeof defaultAxisConfig>
  const before = structuredClone(all)
  const osr2 = modelAxisConfig(all, 'OSR2')
  assert.deepEqual(AXIS_KEYS.filter(k => osr2[k].on), ['twist', 'roll', 'pitch'])
  assert.deepEqual(osr2.surge, { ...lim, on: false })
  assert.deepEqual(osr2.sway, { ...lim, on: false })
  assert.deepEqual(osr2.twist, lim)
  assert.deepEqual(all, before)
  assert.notEqual(osr2, all)
})

test('the SR6 config equals the stored one', () => {
  const all = { ...cfg(), surge: { ...lim }, sway: { ...lim } }
  assert.deepEqual(modelAxisConfig(all, 'SR6'), all)
})
