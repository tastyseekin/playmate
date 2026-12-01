import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import { EMU_ASSET, openEmulator, previewTcode } from '../src/emulator.ts'

const mod = (src: string) => `data:text/javascript,${encodeURIComponent(src)}`

// A fake emulator that records into globalThis so the test can inspect it.
const FAKE = mod(`
export class OSREmulator {
  constructor(el, opts) {
    globalThis.__emuCalls = [['new', el, opts]]
    if (opts.model === 'BOOM') throw new Error('no webgl')
  }
  write(t) {
    globalThis.__emuCalls.push(['write', t])
    if (t === 'throw') throw new Error('write failed')
  }
  destroy() {
    globalThis.__emuCalls.push(['destroy'])
    throw new Error('destroy failed')
  }
}
`)

function ctxFor(url: string | null) {
  const logs: unknown[][] = []
  return { logs, ctx: { asset: (p: string) => (p === EMU_ASSET ? url : null), log: (...a: unknown[]) => { logs.push(a) } } }
}

const el = {} as HTMLElement
const calls = () => (globalThis as any).__emuCalls as unknown[][]

describe('previewTcode', () => {
  it('formats channel, 4 digit magnitude and interval', () => {
    assert.equal(previewTcode([{ axis: 'twist', pos: 50 }], 100), 'R05000I100\n')
  })
  it('pads and rounds the magnitude', () => {
    assert.equal(previewTcode([{ axis: 'twist', pos: 0 }], 40), 'R00000I40\n')
    assert.equal(previewTcode([{ axis: 'twist', pos: 100 }], 40), 'R09999I40\n')
    assert.equal(previewTcode([{ axis: 'twist', pos: 1 }], 40), 'R00100I40\n')
  })
  it('clamps position and interval', () => {
    assert.equal(previewTcode([{ axis: 'twist', pos: -20 }], 0), 'R00000I1\n')
    assert.equal(previewTcode([{ axis: 'twist', pos: 300 }], 50000), 'R09999I9999\n')
    assert.equal(previewTcode([{ axis: 'twist', pos: 10 }], 12.6), 'R01000I13\n')
  })
  it('joins frames with one space and ends with a newline', () => {
    assert.equal(previewTcode([{ axis: 'twist', pos: 50 }, { axis: 'surge', pos: 100 }], 20), 'R05000I20 L19999I20\n')
  })
  it('treats a non-finite position as 50', () => {
    assert.equal(previewTcode([{ axis: 'twist', pos: Number.NaN }, { axis: 'roll', pos: Infinity }], 20), 'R05000I20 R15000I20\n')
  })
  it('drops an unknown axis', () => {
    assert.equal(previewTcode([{ axis: 'nope' as any, pos: 50 }, { axis: 'pitch', pos: 50 }], 20), 'R25000I20\n')
    assert.equal(previewTcode([{ axis: 'nope' as any, pos: 50 }], 20), '')
  })
  it('gives an empty string for no frames', () => {
    assert.equal(previewTcode([], 20), '')
  })
})

describe('openEmulator', () => {
  it('returns null when the asset is absent', async () => {
    const { ctx } = ctxFor(null)
    assert.equal(await openEmulator(ctx, el, 'OSR2'), null)
  })
  it('returns null when the import fails', async () => {
    const { ctx, logs } = ctxFor(mod('throw new Error("bad module")'))
    assert.equal(await openEmulator(ctx, el, 'OSR2'), null)
    assert.ok(logs.length > 0)
  })
  it('returns null when the module has no OSREmulator', async () => {
    const { ctx } = ctxFor(mod('export const x = 1'))
    assert.equal(await openEmulator(ctx, el, 'OSR2'), null)
  })
  it('returns null when the constructor throws', async () => {
    const { ctx, logs } = ctxFor(FAKE)
    assert.equal(await openEmulator(ctx, el, 'BOOM' as any), null)
    assert.ok(logs.length > 0)
  })
  it('passes the element and the model through', async () => {
    const { ctx } = ctxFor(FAKE)
    const emu = await openEmulator(ctx, el, 'SR6')
    assert.ok(emu)
    assert.equal(calls()[0][1], el)
    assert.deepEqual(calls()[0][2], { model: 'SR6' })
    emu.write('R05000I40\n')
    assert.deepEqual(calls()[1], ['write', 'R05000I40\n'])
  })
  it('never throws from write and destroy, and destroys once', async () => {
    const { ctx, logs } = ctxFor(FAKE)
    const emu = await openEmulator(ctx, el, 'OSR2')
    assert.ok(emu)
    assert.doesNotThrow(() => emu.write('throw'))
    assert.doesNotThrow(() => emu.destroy())
    assert.doesNotThrow(() => emu.destroy())
    assert.doesNotThrow(() => emu.write('R05000I40\n'))
    assert.equal(calls().filter(c => c[0] === 'destroy').length, 1)
    assert.equal(calls().filter(c => c[0] === 'write').length, 1)
    assert.equal(logs.length, 2)
  })
  it('reuses the imported module for the same URL', async () => {
    const { ctx } = ctxFor(mod('globalThis.__loads = (globalThis.__loads ?? 0) + 1\nexport class OSREmulator { write() {} destroy() {} }'))
    await openEmulator(ctx, el, 'OSR2')
    await openEmulator(ctx, el, 'SR6')
    assert.equal((globalThis as any).__loads, 1)
  })
})
