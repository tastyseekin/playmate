import assert from 'node:assert/strict'
import { test } from 'node:test'
import { PREVIEW_CENTRE, previewPeriodS, previewPose, previewSummary } from '../src/axesPreview.ts'

const lim = { maxSpm: 30, minDepth: 10, maxDepth: 50 }

test('previewPeriodS: the period matches the speed and is Infinity at 0', () => {
  assert.equal(previewPeriodS({ maxSpm: 30 }), 2)
  assert.equal(previewPeriodS({ maxSpm: 60 }), 1)
  assert.equal(previewPeriodS({ maxSpm: 0 }), Infinity)
  assert.equal(previewPeriodS({ maxSpm: -5 }), Infinity)
  assert.equal(previewPeriodS({ maxSpm: Number.NaN }), Infinity)
})

test('previewPose: the position never leaves centre -/+ maxDepth/2', () => {
  for (let i = 0; i <= 2000; i++) {
    const { pos } = previewPose(lim, i * 0.01)
    assert.ok(pos >= PREVIEW_CENTRE - 25 - 1e-9 && pos <= PREVIEW_CENTRE + 25 + 1e-9, String(pos))
  }
})

test('previewPose: reaches the widest swing at the quarter period', () => {
  const quarter = previewPeriodS(lim) / 4
  assert.ok(Math.abs(previewPose(lim, quarter).pos - 75) < 1e-9)
  assert.ok(Math.abs(previewPose(lim, quarter * 3).pos - 25) < 1e-9)
})

test('previewPose: maxSpm 0 stays at the centre', () => {
  for (const t of [0, 0.5, 3, 1e6])
    assert.equal(previewPose({ ...lim, maxSpm: 0 }, t).pos, PREVIEW_CENTRE)
})

test('previewPose: outer and inner bounds follow maxDepth and minDepth', () => {
  const p = previewPose(lim, 0)
  assert.deepEqual([p.outerLo, p.outerHi, p.innerLo, p.innerHi], [25, 75, 45, 55])
  const q = previewPose({ maxSpm: 10, minDepth: 0, maxDepth: 100 }, 0)
  assert.deepEqual([q.outerLo, q.outerHi, q.innerLo, q.innerHi], [0, 100, 50, 50])
})

test('previewPose: swapped min and max are repaired', () => {
  const swapped = previewPose({ maxSpm: 30, minDepth: 50, maxDepth: 10 }, 0.5)
  const right = previewPose({ maxSpm: 30, minDepth: 10, maxDepth: 50 }, 0.5)
  assert.deepEqual(swapped, right)
})

test('previewPose: NaN, Infinity and negative inputs give a finite pose inside 0-100', () => {
  const bad = [Number.NaN, Infinity, -Infinity, -20]
  for (const a of bad) {
    for (const b of bad) {
      for (const t of [...bad, 1.3]) {
        const p = previewPose({ maxSpm: a, minDepth: b, maxDepth: a }, t)
        for (const v of Object.values(p)) {
          assert.ok(Number.isFinite(v) && v >= 0 && v <= 100, `${a} ${b} ${t}: ${v}`)
        }
      }
    }
  }
  assert.equal(previewPose({ maxSpm: -30, minDepth: 10, maxDepth: 50 }, 0.4).pos, PREVIEW_CENTRE)
  assert.ok(Number.isFinite(previewPose(lim, Infinity).pos))
})

test('previewSummary: normal sentence', () => {
  assert.equal(previewSummary('Twist', lim), 'Twist: swings between 10% and 50% of its range, up to 30 cycles a minute.')
})

test('previewSummary: still when the fastest speed is 0', () => {
  assert.equal(previewSummary('Twist', { ...lim, maxSpm: 0 }), 'Twist: stays still (fastest speed is 0).')
})

test('previewSummary: equal min and max name one swing', () => {
  assert.equal(
    previewSummary('Roll', { maxSpm: 1, minDepth: 40, maxDepth: 40 }),
    'Roll: swings 40% of its range, up to 1 cycle a minute.',
  )
})
