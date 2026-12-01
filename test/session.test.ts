import assert from 'node:assert/strict'
import { mock, test } from 'node:test'
import { AXIS_KEYS, DEFAULT_AXIS_LIMITS } from '../src/axes.ts'
import { RecordingAxisOutput } from '../src/axisOutput.ts'
import { Playmate } from '../src/session.ts'

/** Just enough of playhound for the session's bookkeeping. */
function fakeCtx(player: { playing: boolean, hasScript: boolean, title: string | null, audible?: boolean | null }, settings: Record<string, unknown> = {}) {
  const sets: unknown[] = []
  const unlocked: string[] = []
  const progress: [string, number][] = []
  const stored = new Map<string, unknown>()
  const noop = () => () => {}
  const ctx: any = {
    manifest: { id: 'playmate', name: 'playmate', version: '0' },
    settings: { get: () => undefined, all: () => settings, set: () => {}, onChange: noop },
    storage: { get: async (k: string) => stored.get(k), set: async (k: string, v: unknown) => void stored.set(k, v), del: async (k: string) => void stored.delete(k) },
    ui: { settings: () => {}, panel: () => {}, openPanel: () => {}, openSettings: () => {}, style: () => {}, toast: () => {} },
    player: { state: () => ({ ...player, time: 0, duration: 100 }), onChange: noop, script: () => null, frame: () => null },
    library: { list: async () => [], analyse: async () => {}, onChange: noop },
    playback: { play: async () => true, pause: () => {}, resume: () => {}, onEnded: noop },
    motion: {
      take: () => ({ active: true, set: (t: unknown) => sets.push(t), hold: () => {}, release: () => {} }),
      readout: () => ({ spm: 0, depth: 0, pos: 0.5, maxSpm: 150, device: true }),
    },
    safety: { panicked: () => false, onPanic: noop },
    net: { fetch: async () => new Response('') },
    achievements: { define: () => {}, unlock: (id: string) => unlocked.push(id) > 0, progress: (id: string, n: number) => progress.push([id, n]), unlocked: () => ({}) },
    asset: () => null,
    log: () => {},
  }
  return { ctx, sets, unlocked, progress, stored }
}

test('movement tags wait while her video plays, and are reported as held for it', () => {
  const { ctx, sets } = fakeCtx({ playing: true, hasScript: true, title: 'clip.mp4' })
  const pm = new Playmate(ctx, { tickMs: 1e9 })
  pm.control = ctx.motion.take()
  pm.videoId = 'clip.mp4'
  const before = { ...pm.motion }
  assert.equal(pm.apply([{ kind: 'speed', value: 90 }]), 'video')
  assert.deepEqual(pm.motion, before)
  assert.equal(sets.length, 0)
  // More time still counts mid-video.
  assert.equal(pm.apply([{ kind: 'more', minutes: 5 }]), 'video')
  pm.dispose()
})

test('without a video they go through', () => {
  const { ctx, sets } = fakeCtx({ playing: false, hasScript: false, title: null })
  const pm = new Playmate(ctx, { tickMs: 1e9 })
  pm.control = ctx.motion.take()
  assert.equal(pm.apply([{ kind: 'speed', value: 90 }]), null)
  assert.equal(pm.motion.spm, 90)
  assert.equal(sets.length, 1)
  pm.dispose()
})

test('a scripted video he put on himself counts too, and pausing it gives the device back', () => {
  const player = { playing: true, hasScript: true, title: 'his.mp4' }
  const { ctx, sets } = fakeCtx(player)
  const pm = new Playmate(ctx, { tickMs: 1e9 })
  pm.control = ctx.motion.take()
  assert.equal(pm.apply([{ kind: 'speed', value: 90 }]), 'video')
  assert.equal(sets.length, 0)
  assert.equal(pm.currentVideoTitle(), 'his')
  player.playing = false
  assert.equal(pm.apply([{ kind: 'speed', value: 90 }]), null)
  assert.equal(sets.length, 1)
  pm.dispose()
})

test('over a video with its own sound she waits twice as long before talking over it', () => {
  // Quiet after 20 s by default: 30 s over a video, 60 s while its sound is heard.
  for (const [audible, quietS, talks] of [[false, 35, true], [null, 35, true], [true, 35, false], [true, 65, true]] as const) {
    const { ctx } = fakeCtx({ playing: true, hasScript: true, title: 'clip.mp4', audible }, { lead: true })
    const pm = new Playmate(ctx, { tickMs: 1e9 })
    const any = pm as any
    pm.running = true
    pm.startedAt = Date.now()
    pm.lastActivity = Date.now() - quietS * 1000
    any.tick()
    assert.equal(any.lastVideoNudge > 0, talks, `audible ${audible}, ${quietS} s quiet`)
    pm.dispose()
  }
})

test('her edges count toward On the edge, one at a time, kept in storage', async () => {
  const { ctx, progress } = fakeCtx({ playing: false, hasScript: false, title: null })
  const pm = new Playmate(ctx, { tickMs: 1e9 })
  pm.control = ctx.motion.take()
  pm.apply([{ kind: 'edge' }])
  pm.apply([{ kind: 'edge' }])
  await pm.awards.count('edges')
  assert.deepEqual(progress, [['edges', 1], ['edges', 2], ['edges', 3]])
  assert.equal(await ctx.storage.get('count:edges'), 3)
  pm.dispose()
})

test('starting a session earns First date', () => {
  const { ctx, unlocked } = fakeCtx({ playing: false, hasScript: false, title: null })
  const pm = new Playmate(ctx, { tickMs: 1e9 })
  pm.start()
  assert.ok(unlocked.includes('first-session'))
  pm.dispose()
})

const idle = { playing: false, hasScript: false, title: null }

/** A session with a recording axis output; the master switch is on unless the settings say otherwise. */
function axisSession(settings: Record<string, unknown> = { extraAxes: true }, out = new RecordingAxisOutput()) {
  const f = fakeCtx(idle, settings)
  const pm = new Playmate(f.ctx, { tickMs: 1e9, axisOut: out })
  return { ...f, pm, out }
}

test('the axis limits round-trip through storage', async () => {
  const { ctx, pm } = axisSession()
  pm.setAxisLimits('twist', { on: true, maxSpm: 45, minDepth: 5, maxDepth: 60 })
  pm.dispose()
  const again = new Playmate(ctx, { tickMs: 1e9, axisOut: new RecordingAxisOutput() })
  await again.loadAxes()
  assert.deepEqual(again.axisConfig.twist, { on: true, maxSpm: 45, minDepth: 5, maxDepth: 60 })
  assert.deepEqual(again.axisConfig.roll, DEFAULT_AXIS_LIMITS)
  again.dispose()
})

test('startup loading brings the axis limits along', async () => {
  const { pm, stored } = axisSession()
  stored.set('axes', { sway: { on: true, maxSpm: 20, minDepth: 0, maxDepth: 40 } })
  await pm.loadPrompts()
  assert.equal(pm.axisConfig.sway.on, true)
  pm.dispose()
})

test('garbage in storage falls back to the default axis limits', async () => {
  for (const junk of ['nope', 42, null, [], { twist: 'x', roll: { on: 'yes', maxSpm: 'fast', minDepth: -5, maxDepth: 9000 } }]) {
    const { pm, stored } = axisSession()
    stored.set('axes', junk)
    await pm.loadAxes()
    for (const k of AXIS_KEYS) {
      assert.equal(pm.axisConfig[k].on, false, `${JSON.stringify(junk)} ${k}`)
      assert.ok(pm.axisConfig[k].maxSpm >= 0 && pm.axisConfig[k].maxSpm <= 200)
      assert.ok(pm.axisConfig[k].minDepth >= 0 && pm.axisConfig[k].minDepth <= pm.axisConfig[k].maxDepth && pm.axisConfig[k].maxDepth <= 100)
    }
    pm.dispose()
  }
})

test('a storage that throws leaves the axis defaults and does not throw', async () => {
  const { ctx, pm } = axisSession()
  ctx.storage.get = async () => {
    throw new Error('disk')
  }
  await pm.loadAxes()
  assert.deepEqual(pm.axisConfig.twist, DEFAULT_AXIS_LIMITS)
  pm.dispose()
})

test('axesActive needs the master switch, an available output and one axis on', () => {
  for (const [settings, available, axisOn, expected] of [
    [{ extraAxes: true }, true, true, true],
    [{ extraAxes: false }, true, true, false],
    [{}, true, true, false],
    [{ extraAxes: true }, false, true, false],
    [{ extraAxes: true }, true, false, false],
  ] as const) {
    const { pm } = axisSession(settings, new RecordingAxisOutput({ available }))
    if (axisOn)
      pm.setAxisLimits('roll', { on: true })
    assert.equal(pm.axesActive(), expected, JSON.stringify({ settings, available, axisOn }))
    pm.dispose()
  }
})

test('setAxisLimits clamps, keeps min below max, and persists', () => {
  const { pm, stored } = axisSession()
  pm.setAxisLimits('pitch', { maxSpm: 999, minDepth: -10, maxDepth: 150 })
  assert.deepEqual(pm.axisConfig.pitch, { on: false, maxSpm: 200, minDepth: 0, maxDepth: 100 })
  // NaN and strings change nothing.
  pm.setAxisLimits('pitch', { maxSpm: Number.NaN, minDepth: '5' as unknown as number })
  assert.deepEqual(pm.axisConfig.pitch, { on: false, maxSpm: 200, minDepth: 0, maxDepth: 100 })
  // A depth pushed past the other one takes it along.
  pm.setAxisLimits('pitch', { maxDepth: 30 })
  pm.setAxisLimits('pitch', { minDepth: 50 })
  assert.deepEqual([pm.axisConfig.pitch.minDepth, pm.axisConfig.pitch.maxDepth], [50, 50])
  pm.setAxisLimits('pitch', { maxDepth: 20 })
  assert.deepEqual([pm.axisConfig.pitch.minDepth, pm.axisConfig.pitch.maxDepth], [20, 20])
  // Both at once, the wrong way round: swapped.
  pm.setAxisLimits('pitch', { minDepth: 80, maxDepth: 40 })
  assert.deepEqual([pm.axisConfig.pitch.minDepth, pm.axisConfig.pitch.maxDepth], [40, 80])
  assert.deepEqual((stored.get('axes') as any).pitch, pm.axisConfig.pitch)
  assert.deepEqual(pm.axisConfig.twist, DEFAULT_AXIS_LIMITS)
  pm.dispose()
})

test('lowering a limit holds the axis state to it, and the output follows', () => {
  const { pm, out } = axisSession()
  pm.setAxisLimits('surge', { on: true, maxSpm: 60, minDepth: 0, maxDepth: 80 })
  pm.axes.surge = { spm: 50, ratio: null, depth: 70, pos: 50, shape: 'sine', phase: 0 }
  pm.setAxisLimits('surge', { maxSpm: 20, maxDepth: 40 })
  assert.equal(pm.axes.surge.spm, 20)
  assert.equal(pm.axes.surge.depth, 40)
  const last = out.calls.at(-1)!
  assert.equal(last.op, 'set')
  assert.deepEqual([last.axis, last.target!.spm, last.target!.depth], ['surge', 20, 40])
  pm.dispose()
})

test('switching an axis off stills it on the output and in its state', () => {
  const { pm, out } = axisSession()
  pm.setAxisLimits('twist', { on: true })
  pm.axes.twist = { spm: 15, ratio: null, depth: 30, pos: 50, shape: 'sine', phase: 0 }
  pm.setAxisLimits('twist', { on: false })
  assert.deepEqual(out.calls.at(-1), { op: 'still', axis: 'twist' })
  assert.equal(pm.axes.twist.spm, 0)
  pm.dispose()
})

test('axisInfo hands out copies of the limits', () => {
  const { pm } = axisSession()
  const info = pm.axisInfo()
  assert.equal(info.masterOn, true)
  assert.equal(info.available, true)
  assert.deepEqual(info.axes.map(a => [a.key, a.channel]), [['twist', 'R0'], ['roll', 'R1'], ['pitch', 'R2'], ['surge', 'L1'], ['sway', 'L2']])
  info.axes[0].limits.maxSpm = 200
  info.axes[0].limits.on = true
  assert.deepEqual(pm.axisConfig.twist, DEFAULT_AXIS_LIMITS)
  pm.dispose()
})

test('testAxis does nothing for an off axis, an unavailable output, or the master switch off', () => {
  const cases: [Record<string, unknown>, boolean, boolean][] = [
    [{ extraAxes: true }, true, false],
    [{ extraAxes: true }, false, true],
    [{ extraAxes: false }, true, true],
  ]
  for (const [settings, available, axisOn] of cases) {
    const { pm, out } = axisSession(settings, new RecordingAxisOutput({ available }))
    if (axisOn)
      pm.setAxisLimits('twist', { on: true })
    out.calls.length = 0
    pm.testAxis('twist')
    assert.deepEqual(out.calls, [], JSON.stringify({ settings, available, axisOn }))
    pm.dispose()
  }
})

test('testAxis does nothing while panicked or after the safe word', () => {
  const { ctx, pm, out } = axisSession()
  pm.setAxisLimits('twist', { on: true })
  out.calls.length = 0
  pm.safeHold = true
  pm.testAxis('twist')
  pm.safeHold = false
  ctx.safety.panicked = () => true
  pm.testAxis('twist')
  assert.deepEqual(out.calls, [])
  pm.dispose()
})

test('testAxis moves only that axis, inside its limits, then stills it', () => {
  mock.timers.enable({ apis: ['setTimeout'] })
  try {
    const { pm, out } = axisSession()
    pm.setAxisLimits('twist', { on: true, maxSpm: 4, minDepth: 10, maxDepth: 30 })
    pm.setAxisLimits('roll', { on: true })
    out.calls.length = 0
    pm.testAxis('twist')
    assert.deepEqual(out.calls, [{ op: 'set', axis: 'twist', target: { spm: 4, depth: 20, pos: 50, shape: 'sine', phase: 0 } }])
    mock.timers.tick(3999)
    assert.equal(out.running.has('twist'), true)
    mock.timers.tick(1)
    assert.equal(out.running.has('twist'), false)
    assert.deepEqual(out.calls.at(-1), { op: 'still', axis: 'twist' })
    assert.ok(out.calls.every(c => c.axis === 'twist'))
    pm.dispose()
  }
  finally {
    mock.timers.reset()
  }
})

test('every axis tested at its widest limits stays inside them', () => {
  mock.timers.enable({ apis: ['setTimeout'] })
  try {
    const { pm, out } = axisSession()
    for (const k of AXIS_KEYS) {
      pm.setAxisLimits(k, { on: true, maxSpm: 200, minDepth: 0, maxDepth: 100 })
      pm.testAxis(k)
    }
    const sets = out.calls.filter(c => c.op === 'set')
    assert.equal(sets.length, AXIS_KEYS.length)
    for (const c of sets) {
      const t = c.target!
      assert.ok(t.spm <= 10 && t.depth <= 100 && t.pos - t.depth / 2 >= 0 && t.pos + t.depth / 2 <= 100)
    }
    pm.dispose()
  }
  finally {
    mock.timers.reset()
  }
})

test('a second testAxis restarts the timer', () => {
  mock.timers.enable({ apis: ['setTimeout'] })
  try {
    const { pm, out } = axisSession()
    pm.setAxisLimits('sway', { on: true })
    pm.testAxis('sway')
    mock.timers.tick(3000)
    pm.testAxis('sway')
    mock.timers.tick(3000)
    assert.equal(out.running.has('sway'), true)
    mock.timers.tick(1000)
    assert.equal(out.running.has('sway'), false)
    assert.equal(out.calls.filter(c => c.op === 'still').length, 1)
    pm.dispose()
  }
  finally {
    mock.timers.reset()
  }
})

test('changing the limits of an axis ends its running test', () => {
  mock.timers.enable({ apis: ['setTimeout'] })
  try {
    const { pm, out } = axisSession()
    pm.setAxisLimits('twist', { on: true })
    pm.testAxis('twist')
    pm.setAxisLimits('twist', { maxDepth: 20 })
    assert.equal(out.running.has('twist'), false)
    pm.dispose()
  }
  finally {
    mock.timers.reset()
  }
})

test('dispose stops a running test, stops all axes and releases the output', () => {
  mock.timers.enable({ apis: ['setTimeout'] })
  try {
    const { pm, out } = axisSession()
    pm.setAxisLimits('twist', { on: true })
    pm.testAxis('twist')
    pm.dispose()
    assert.deepEqual(out.calls.slice(-3).map(c => c.op), ['still', 'stopAll', 'release'])
    assert.equal(out.running.size, 0)
    // The test's timer is gone: nothing more happens.
    const n = out.calls.length
    mock.timers.tick(10_000)
    assert.equal(out.calls.length, n)
  }
  finally {
    mock.timers.reset()
  }
})

test('without a playhound axis API the extra axes stay inert', () => {
  const { ctx } = fakeCtx(idle, { extraAxes: true })
  const pm = new Playmate(ctx, { tickMs: 1e9 })
  pm.setAxisLimits('twist', { on: true })
  assert.equal(pm.axisInfo().available, false)
  assert.equal(pm.axesActive(), false)
  pm.testAxis('twist')
  pm.dispose()
})
