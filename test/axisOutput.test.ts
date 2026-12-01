import assert from 'node:assert/strict'
import { test } from 'node:test'
import { AXIS_KEYS } from '../src/axes.ts'
import { createAxisOutput, guardedOutput, HostAxisOutput, NullAxisOutput, RecordingAxisOutput } from '../src/axisOutput.ts'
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

test('guardedOutput: errors are logged and never rethrown, availability passes through', () => {
  const boom = () => {
    throw new Error('boom')
  }
  const inner = { available: false, canDrive: boom, set: boom, still: boom, stopAll: boom, release: boom }
  const logged: unknown[][] = []
  const out = guardedOutput(inner, (...a) => void logged.push(a))
  assert.equal(out.available, false)
  assert.equal(out.canDrive('twist'), false)
  assert.doesNotThrow(() => {
    out.set('twist', target)
    out.still('twist')
    out.stopAll()
    out.release()
  })
  assert.equal(logged.length, 4)
  assert.ok(logged.every(a => a[1] instanceof Error))
})

test('guardedOutput: calls reach the inner output with their arguments', () => {
  const inner = new RecordingAxisOutput()
  const out = guardedOutput(inner, () => {})
  out.set('roll', target)
  out.still('roll')
  out.stopAll()
  out.release()
  assert.deepEqual(inner.calls, [{ op: 'set', axis: 'roll', target }, { op: 'still', axis: 'roll' }, { op: 'stopAll' }, { op: 'release' }])
  assert.equal(guardedOutput(inner, () => {}).available, true)
})

test('NullAxisOutput and RecordingAxisOutput: canDrive', () => {
  assert.equal(new NullAxisOutput().canDrive(), false)
  assert.equal(new RecordingAxisOutput().canDrive(), true)
})

test('guardedOutput: availability and canDrive are read through, not copied', () => {
  const state = { available: false, can: false }
  const inner = {
    get available() {
      return state.available
    },
    canDrive: () => state.can,
    set() {},
    still() {},
    stopAll() {},
    release() {},
  }
  const out = guardedOutput(inner, () => {})
  assert.deepEqual([out.available, out.canDrive('roll')], [false, false])
  state.available = true
  state.can = true
  assert.deepEqual([out.available, out.canDrive('roll')], [true, true])
})

type Calls = [string, ...unknown[]][]

/** A host with per-axis output: readout lists `channels`, take hands out controls that record their calls. */
function fakeHost(channels: string[] | null = ['R0', 'R1', 'R2', 'L1', 'L2']) {
  const host = {
    channels: channels as string[] | null,
    readoutThrows: false,
    takeThrows: false,
    takeNull: false,
    withoutAxes: false,
    takes: [] as unknown[],
    controls: [] as { active: boolean, calls: Calls, axes?: object, release: () => void }[],
    logged: [] as unknown[][],
  }
  const ctx = {
    log: (...a: unknown[]) => void host.logged.push(a),
    motion: {
      readout: () => {
        if (host.readoutThrows)
          throw new Error('readout')
        return host.channels === null ? {} : { axes: host.channels }
      },
      take: (opts?: unknown) => {
        host.takes.push(opts)
        if (host.takeThrows)
          throw new Error('take')
        if (host.takeNull)
          return null
        const c: { active: boolean, calls: Calls, axes?: object, release: () => void } = {
          active: true,
          calls: [],
          release: () => void c.calls.push(['release']),
        }
        if (!host.withoutAxes) {
          c.axes = {
            channels: host.channels ?? [],
            set: (ch: string, t: unknown) => void c.calls.push(['set', ch, t]),
            still: (ch: string) => void c.calls.push(['still', ch]),
            stopAll: () => void c.calls.push(['stopAll']),
          }
        }
        host.controls.push(c)
        return c
      },
    },
  }
  return { host, ctx: ctx as unknown as ConstructorParameters<typeof HostAxisOutput>[0] }
}

test('HostAxisOutput: unavailable while readout has no axes, an empty list, or throws', () => {
  for (const channels of [null, []]) {
    const { host, ctx } = fakeHost(channels)
    assert.equal(new HostAxisOutput(ctx).available, false, String(channels))
    assert.equal(host.takes.length, 0)
  }
  const { host, ctx } = fakeHost()
  host.readoutThrows = true
  const out = new HostAxisOutput(ctx)
  assert.equal(out.available, false)
  assert.equal(out.canDrive('twist'), false)
  assert.doesNotThrow(() => out.set('twist', target))
  assert.equal(host.takes.length, 0)
})

test('HostAxisOutput: never takes while readout lists no axes, whatever is called (an old host would hand over the stroke)', () => {
  for (const channels of [null, []]) {
    const { host, ctx } = fakeHost(channels)
    const out = new HostAxisOutput(ctx)
    out.set('twist', target)
    out.still('twist')
    out.stopAll()
    out.set('roll', target)
    out.release()
    assert.equal(host.takes.length, 0, String(channels))
    assert.equal(host.controls.length, 0)
  }
})

test('HostAxisOutput: the first set takes the axes only, once, and the host call carries 0-1 units without ratio', () => {
  const { host, ctx } = fakeHost()
  const out = new HostAxisOutput(ctx)
  assert.equal(out.available, true)
  assert.equal(host.takes.length, 0)
  out.set('roll', { spm: 12, depth: 30, pos: 40, shape: 'ease', phase: 25 })
  out.set('sway', target)
  assert.deepEqual(host.takes, [{ stroke: false }])
  assert.deepEqual(host.controls[0].calls[0], ['set', 'R1', { spm: 12, depth: 0.3, center: 0.4, shape: 'ease', phase: 0.25 }])
  assert.deepEqual(host.controls[0].calls[1], ['set', 'L2', { spm: 20, depth: 0.3, center: 0.5, shape: 'sine', phase: 0.25 }])
  for (const c of host.controls[0].calls)
    assert.equal('ratio' in (c[2] as object), false)
})

test('HostAxisOutput: still and stopAll are forwarded to the held axes and never take', () => {
  const { host, ctx } = fakeHost()
  const out = new HostAxisOutput(ctx)
  out.still('twist')
  out.stopAll()
  assert.equal(host.takes.length, 0)
  out.set('twist', target)
  out.still('pitch')
  out.stopAll()
  assert.deepEqual(host.controls[0].calls.slice(1), [['still', 'R2'], ['stopAll']])
  assert.equal(host.takes.length, 1)
})

test('HostAxisOutput: release hands the axes back once; later calls do nothing', () => {
  const { host, ctx } = fakeHost()
  const out = new HostAxisOutput(ctx)
  out.set('twist', target)
  out.release()
  out.release()
  out.set('roll', target)
  out.still('twist')
  out.stopAll()
  assert.equal(out.available, false)
  assert.equal(host.takes.length, 1)
  assert.deepEqual(host.controls[0].calls.map(c => c[0]), ['set', 'release'])
  const never = fakeHost()
  const unused = new HostAxisOutput(never.ctx)
  unused.release()
  unused.set('twist', target)
  assert.equal(never.host.takes.length, 0)
})

test('HostAxisOutput: a control that went inactive is replaced by a new take on the next set', () => {
  const { host, ctx } = fakeHost()
  const out = new HostAxisOutput(ctx)
  out.set('twist', target)
  host.controls[0].active = false
  out.still('twist')
  out.stopAll()
  assert.equal(host.takes.length, 1)
  assert.deepEqual(host.controls[0].calls.map(c => c[0]), ['set'])
  host.channels = []
  out.set('twist', target)
  assert.equal(host.takes.length, 1)
  host.channels = ['R0']
  out.set('twist', target)
  assert.equal(host.takes.length, 2)
  assert.deepEqual(host.controls[1].calls.map(c => c[0]), ['set'])
  out.release()
  assert.deepEqual(host.controls[1].calls.map(c => c[0]), ['set', 'release'])
})

test('HostAxisOutput: take returning null or throwing does not throw, and the next set tries again', () => {
  const { host, ctx } = fakeHost()
  const out = new HostAxisOutput(ctx)
  host.takeNull = true
  assert.doesNotThrow(() => out.set('twist', target))
  host.takeNull = false
  host.takeThrows = true
  assert.doesNotThrow(() => out.set('twist', target))
  assert.ok(host.logged.length >= 1)
  host.takeThrows = false
  out.set('twist', target)
  assert.equal(host.takes.length, 3)
  assert.equal(host.controls.length, 1)
  assert.equal(host.controls[0].calls.length, 1)
})

test('HostAxisOutput: a host call that throws is logged, not thrown', () => {
  const { host, ctx } = fakeHost()
  const out = new HostAxisOutput(ctx)
  out.set('twist', target)
  const held = host.controls[0] as unknown as Record<string, Record<string, () => void> | (() => void)>
  const fail = (k: string) => () => {
    throw new Error(k)
  }
  for (const k of ['set', 'still', 'stopAll'])
    (held.axes as Record<string, () => void>)[k] = fail(k)
  held.release = fail('release')
  assert.doesNotThrow(() => {
    out.set('twist', target)
    out.still('twist')
    out.stopAll()
    out.release()
  })
  assert.equal(host.logged.length, 4)
})

test('HostAxisOutput: a control without axes makes it unavailable, and is handed back', () => {
  const { host, ctx } = fakeHost()
  host.withoutAxes = true
  const out = new HostAxisOutput(ctx)
  assert.equal(out.available, true)
  out.set('twist', target)
  assert.equal(out.available, false)
  out.set('twist', target)
  assert.equal(host.takes.length, 1)
  assert.deepEqual(host.controls[0].calls, [['release']])
})

test('HostAxisOutput: canDrive follows the channels readout lists now', () => {
  const { host, ctx } = fakeHost(['R0', 'L1'])
  const out = new HostAxisOutput(ctx)
  assert.deepEqual(AXIS_KEYS.map(k => out.canDrive(k)), [true, false, false, true, false])
  host.channels = []
  assert.equal(out.canDrive('twist'), false)
  host.channels = ['R1']
  assert.deepEqual([out.available, out.canDrive('roll'), out.canDrive('twist')], [true, true, false])
})

test('createAxisOutput: a host with readout and take gets the host output; one without stays null', () => {
  const { ctx } = fakeHost()
  assert.ok(createAxisOutput(ctx) instanceof HostAxisOutput)
  assert.ok(createAxisOutput({ motion: { readout: () => ({}) } } as unknown as PluginContext) instanceof NullAxisOutput)
})
