import assert from 'node:assert/strict'
import { test } from 'node:test'
import { AXIS_KEYS, defaultAxisConfig, PATTERNS } from '../src/axes.ts'
import type { AxisKey } from '../src/axes.ts'
import { expandPattern } from '../src/combos.ts'

const cfgWith = (...on: AxisKey[]) => {
  const cfg = defaultAxisConfig()
  for (const k of on)
    cfg[k].on = true
  return cfg
}

const shape = (name: Parameters<typeof expandPattern>[0], ...on: AxisKey[]) =>
  expandPattern(name, cfgWith(...on)).map(m => m.kind === 'axis' ? [m.axis, m.ratio, m.phase] : [])

test('circle: roll and pitch at half speed, a quarter turn apart', () => {
  assert.deepEqual(shape('circle', 'roll', 'pitch'), [['roll', 0.5, 0], ['pitch', 0.5, 25]])
})

test('circle: falls back to surge and sway when roll and pitch are not both on', () => {
  assert.deepEqual(shape('circle', 'surge', 'sway'), [['surge', 0.5, 0], ['sway', 0.5, 25]])
  assert.deepEqual(shape('circle', 'roll', 'surge', 'sway'), [['surge', 0.5, 0], ['sway', 0.5, 25]])
})

test('circle: prefers roll and pitch when every axis is on', () => {
  assert.deepEqual(shape('circle', ...AXIS_KEYS), [['roll', 0.5, 0], ['pitch', 0.5, 25]])
})

test('figure8: sway at half speed, surge at double that, a quarter turn apart', () => {
  assert.deepEqual(shape('figure8', 'sway', 'surge'), [['sway', 0.5, 0], ['surge', 1, 25]])
  assert.deepEqual(shape('figure8', ...AXIS_KEYS), [['sway', 0.5, 0], ['surge', 1, 25]])
})

test('figure8: falls back to roll and pitch with the same ratios and phases', () => {
  assert.deepEqual(shape('figure8', 'roll', 'pitch'), [['roll', 0.5, 0], ['pitch', 1, 25]])
})

test('rock: pitch at stroke speed, else roll', () => {
  assert.deepEqual(shape('rock', 'pitch', 'roll'), [['pitch', 1, 0]])
  assert.deepEqual(shape('rock', 'roll'), [['roll', 1, 0]])
})

test('swirl: twist at quarter speed plus the roll and pitch circle', () => {
  assert.deepEqual(shape('swirl', 'twist', 'roll', 'pitch'), [['twist', 0.25, 0], ['roll', 0.5, 0], ['pitch', 0.5, 25]])
})

test('swirl: twist alone, or roll and pitch alone, is fine', () => {
  assert.deepEqual(shape('swirl', 'twist'), [['twist', 0.25, 0]])
  assert.deepEqual(shape('swirl', 'roll', 'pitch'), shape('circle', 'roll', 'pitch'))
  assert.deepEqual(shape('swirl', 'twist', 'roll'), [['twist', 0.25, 0]])
})

test('missing axes are skipped: a single axis circle or figure8 gives []', () => {
  for (const k of AXIS_KEYS) {
    assert.deepEqual(expandPattern('circle', cfgWith(k)), [], k)
    assert.deepEqual(expandPattern('figure8', cfgWith(k)), [], k)
  }
})

test('nothing on gives [] for every pattern', () => {
  for (const name of PATTERNS)
    assert.deepEqual(expandPattern(name, defaultAxisConfig()), [], name)
  assert.deepEqual(expandPattern('off', defaultAxisConfig()), [])
})

test('off stills only the axes that are on', () => {
  assert.deepEqual(expandPattern('off', cfgWith('twist', 'sway')), [
    { kind: 'axis', axis: 'twist', still: true },
    { kind: 'axis', axis: 'sway', still: true },
  ])
})

test('every returned move is a valid AxisMove', () => {
  for (const name of [...PATTERNS, 'off'] as const) {
    for (const m of expandPattern(name, cfgWith(...AXIS_KEYS))) {
      assert.equal(m.kind, 'axis', name)
      if (m.kind !== 'axis')
        continue
      assert.ok(AXIS_KEYS.includes(m.axis), name)
      if (m.still)
        continue
      assert.equal(m.shape, 'sine', name)
      assert.equal(m.pos, 50, name)
      for (const n of [m.ratio, m.depth, m.phase])
        assert.ok(typeof n === 'number' && Number.isFinite(n), name)
    }
  }
})

test('expandPattern never reads limits: changing them does not change the output', () => {
  for (const name of [...PATTERNS, 'off'] as const) {
    const a = cfgWith(...AXIS_KEYS)
    const b = cfgWith(...AXIS_KEYS)
    for (const k of AXIS_KEYS) {
      b[k].maxSpm = 1
      b[k].minDepth = 90
      b[k].maxDepth = 95
    }
    assert.deepEqual(expandPattern(name, b), expandPattern(name, a), name)
  }
})
