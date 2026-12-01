import assert from 'node:assert/strict'
import { test } from 'node:test'
import { createAxisOutput, NullAxisOutput, RecordingAxisOutput } from '../src/axisOutput.ts'
import type { AxisTarget } from '../src/axisOutput.ts'
import type { PluginContext } from '../src/types.ts'

const target: AxisTarget = { spm: 20, depth: 30, pos: 50, shape: 'sine', phase: 25 }

test('NullAxisOutput: unavailable and never throws', () => {
  const out = new NullAxisOutput()
  assert.equal(out.available, false)
  assert.doesNotThrow(() => {
    out.set('twist', target)
    out.still('roll')
    out.stopAll()
    out.release()
    out.set('sway', target)
    out.release()
  })
})

test('createAxisOutput: unavailable today', () => {
  const out = createAxisOutput({} as PluginContext)
  assert.equal(out.available, false)
  assert.doesNotThrow(() => out.set('surge', target))
})

test('RecordingAxisOutput: logs set, still, stopAll and release in order', () => {
  const out = new RecordingAxisOutput()
  assert.equal(out.available, true)
  out.set('twist', target)
  out.still('twist')
  out.set('roll', target)
  out.stopAll()
  out.release()
  assert.deepEqual(out.calls, [
    { op: 'set', axis: 'twist', target },
    { op: 'still', axis: 'twist' },
    { op: 'set', axis: 'roll', target },
    { op: 'stopAll' },
    { op: 'release' },
  ])
})

test('RecordingAxisOutput: still stops one axis, stopAll leaves none running', () => {
  const out = new RecordingAxisOutput()
  out.set('twist', target)
  out.set('pitch', target)
  out.still('twist')
  assert.deepEqual([...out.running], ['pitch'])
  out.set('sway', target)
  out.stopAll()
  assert.equal(out.running.size, 0)
  assert.equal(out.calls.at(-1)?.op, 'stopAll')
  assert.equal(out.calls.filter(c => c.op === 'still').length, 1)
})

test('RecordingAxisOutput: calls after release are ignored and not logged', () => {
  const out = new RecordingAxisOutput()
  out.set('twist', target)
  out.release()
  const n = out.calls.length
  out.set('roll', target)
  out.still('twist')
  out.stopAll()
  out.release()
  assert.equal(out.calls.length, n)
  assert.equal(out.running.size, 0)
})

test('RecordingAxisOutput: the available option', () => {
  assert.equal(new RecordingAxisOutput({ available: false }).available, false)
  assert.equal(new RecordingAxisOutput({ available: true }).available, true)
  assert.equal(new RecordingAxisOutput().available, true)
})
