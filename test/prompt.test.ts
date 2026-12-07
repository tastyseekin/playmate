import assert from 'node:assert/strict'
import { test } from 'node:test'
import { AXIS_DEFS, AXIS_KEYS, defaultAxisConfig, defaultAxisStates, PATTERNS } from '../src/axes.ts'
import { axesBits, axesSection, DEFAULT_MAIN, statusBits, systemPrompt } from '../src/prompt.ts'

const ch = { id: 'x', name: 'Maki', prompt: 'Be kind.', voice: '', language: '' }
const tech = { language: 'en', limits: { maxSpm: 80, minDepth: 20, maxDepth: 90 }, edgeSeconds: 10, safeWord: 'red' }

function twistRoll() {
  const cfg = defaultAxisConfig()
  cfg.twist = { on: true, maxSpm: 30, minDepth: 10, maxDepth: 50 }
  cfg.roll = { on: true, maxSpm: 24, minDepth: 5, maxDepth: 40 }
  return cfg
}

test('systemPrompt: no axis on gives the same prompt as without the option', () => {
  const plain = systemPrompt(DEFAULT_MAIN, ch, tech, 'library', true)
  assert.equal(systemPrompt(DEFAULT_MAIN, ch, { ...tech, axes: defaultAxisConfig() }, 'library', true), plain)
  assert.equal(axesSection(defaultAxisConfig()), '')
})

test('systemPrompt: the axes layer comes right after the technical block', () => {
  const cfg = twistRoll()
  const p = systemPrompt(DEFAULT_MAIN, ch, { ...tech, axes: cfg }, 'library')
  const plain = systemPrompt(DEFAULT_MAIN, ch, tech)
  assert.ok(p.startsWith(`${plain}\n\n${axesSection(cfg)}`))
})

test('axesSection: names only the axes that are on and states their limits', () => {
  const s = axesSection(twistRoll())
  assert.match(s, /which you may move: twist, roll\./)
  assert.match(s, /twist: up to 30 cycles\/min, swing 10-50%/)
  assert.match(s, /roll: up to 24 cycles\/min, swing 5-40%/)
  assert.match(s, /clamps|cuts everything down/)
})

test('axesSection: never mentions an axis that is off', () => {
  const s = axesSection(twistRoll())
  for (const k of ['pitch', 'surge', 'sway'])
    assert.ok(!s.includes(k), k)
  const only = defaultAxisConfig()
  only.sway = { ...only.sway, on: true }
  const one = axesSection(only)
  for (const k of ['twist', 'roll', 'pitch', 'surge'])
    assert.ok(!one.includes(k), k)
  assert.ok(one.includes('[sway speed 20 depth 40]'))
})

test('axesSection: no TCode channel names', () => {
  const all = defaultAxisConfig()
  for (const k of AXIS_KEYS)
    all[k].on = true
  const s = axesSection(all)
  for (const d of AXIS_DEFS)
    assert.ok(!s.includes(d.channel), d.channel)
  assert.ok(!/\b[LRV]\d\b/.test(s))
})

test('axesSection: lists the pattern names and off', () => {
  const s = axesSection(twistRoll())
  for (const p of [...PATTERNS, 'off'])
    assert.ok(s.includes(p), p)
  assert.ok(s.includes('[pattern circle]'))
})

test('axesSection: tag examples, ratio speed and the stop rules', () => {
  const s = axesSection(twistRoll())
  assert.ok(s.includes('[twist speed 20 depth 40]'))
  assert.ok(s.includes('[roll speed x0.5 phase 25]'))
  assert.match(s, /ignored while a scripted video plays/)
  assert.ok(s.includes('[stop], [axes off] and the safe word'))
})

test('axesBits: empty when no axis is on', () => {
  assert.equal(axesBits(defaultAxisStates(), defaultAxisConfig(), 40), '')
})

test('axesBits: lists only the axes that are on', () => {
  const cfg = twistRoll()
  const st = defaultAxisStates()
  st.twist = { ...st.twist, spm: 12, depth: 40 }
  st.pitch = { ...st.pitch, spm: 20 }
  assert.equal(axesBits(st, cfg, 40), 'twist 12/min 40%, roll still')
})

test('axesBits: a ratio axis follows the stroke speed, held to its limit', () => {
  const cfg = twistRoll()
  const st = defaultAxisStates()
  st.roll = { ...st.roll, ratio: 0.5, depth: 30 }
  assert.equal(axesBits(st, cfg, 40), 'twist still, roll 20/min 30%')
  assert.equal(axesBits(st, cfg, 80), 'twist still, roll 24/min 30%')
})

test('statusBits: unchanged without axes, carries them when present', () => {
  const s = {
    player: { title: '', playing: false, time: 0, duration: 0, hasScript: false },
    motion: { spm: 40, depth: 50, pos: 50, shape: 'sine' },
    device: true,
    control: true,
    edgeLeft: 0,
    safeHold: false,
    elapsedMin: 0,
    sessionMin: 20,
    lead: true,
    video: null,
  } as unknown as Parameters<typeof statusBits>[0]
  const base = statusBits(s)
  assert.ok(!base.includes('twist'))
  assert.equal(statusBits({ ...s, axes: '' }), base)
  assert.equal(statusBits({ ...s, axes: 'twist 12/min 40%' }), `${base}; twist 12/min 40%`)
})

test('axesSection: tells her to use the axes on her own, in the same words for any axes', () => {
  const s = axesSection(twistRoll())
  assert.match(s, /use them on your own initiative, without being asked and without announcing it/)
  assert.match(s, /Never use an axis that is not listed above\.$/)
  const only = defaultAxisConfig()
  only.pitch = { ...only.pitch, on: true }
  assert.match(axesSection(only), /on your own initiative/)
  assert.equal(axesSection(defaultAxisConfig()), '')
})

test('axesSection: the initiative paragraph names no axis that is off and no channel', () => {
  for (const [on, off] of [[['twist', 'roll'], ['pitch', 'surge', 'sway']], [['sway'], ['twist', 'roll', 'pitch', 'surge']]] as const) {
    const cfg = defaultAxisConfig()
    for (const k of on)
      cfg[k].on = true
    const para = axesSection(cfg).split('\n\n').at(-1)!
    assert.match(para, /own initiative/)
    for (const k of off)
      assert.ok(!para.includes(k), k)
    for (const k of AXIS_KEYS)
      assert.ok(!para.includes(k), `${k} is named in the paragraph`)
    assert.ok(!/\b[LRV]\d\b/.test(para))
  }
})
