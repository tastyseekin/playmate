import type { AxisKey } from './axes'
import type { PluginContext } from './types'
import { AXIS_DEFS } from './axes'

export type EmuModel = 'OSR2' | 'SR6'

export interface Emu {
  write: (tcode: string) => void
  destroy: () => void
}

/** The file in the plugin zip that holds the emulator (kept out of index.js: it is 8 MB). */
export const EMU_ASSET = 'osr-emu.mjs'

interface EmuInstance {
  write: (tcode: string) => void
  destroy: () => void
}
type EmuClass = new (el: HTMLElement, opts: { model: EmuModel }) => EmuInstance

// The module, not the instance: reopening the view must not import it again.
const loaded = new Map<string, Promise<EmuClass>>()

function load(url: string): Promise<EmuClass> {
  let p = loaded.get(url)
  if (!p) {
    p = import(/* @vite-ignore */ url).then((mod: { OSREmulator?: EmuClass }) => {
      if (typeof mod.OSREmulator !== 'function')
        throw new Error('no OSREmulator export')
      return mod.OSREmulator
    })
    loaded.set(url, p)
    // A failed import is not cached, so the next open can try again.
    p.catch(() => loaded.delete(url))
  }
  return p
}

/** A second, independent emulator in `el`, or null when it cannot run (file absent, no WebGL, ...). */
export async function openEmulator(ctx: Pick<PluginContext, 'asset' | 'log'>, el: HTMLElement, model: EmuModel): Promise<Emu | null> {
  try {
    const url = ctx.asset(EMU_ASSET)
    if (!url)
      return null
    const OSREmulator = await load(url)
    const emu = new OSREmulator(el, { model })
    let dead = false
    return {
      write(tcode) {
        if (dead)
          return
        try {
          emu.write(tcode)
        }
        catch (e) {
          ctx.log('emulator write failed', e)
        }
      },
      destroy() {
        if (dead)
          return
        dead = true
        try {
          emu.destroy()
        }
        catch (e) {
          ctx.log('emulator destroy failed', e)
        }
      },
    }
  }
  catch (e) {
    try {
      ctx.log('emulator unavailable', e)
    }
    catch {}
    return null
  }
}

const clamp = (n: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, n))

/** TCode for one preview step: `<channel><mag>I<ms>` per frame, space separated, newline ended. */
export function previewTcode(frames: { axis: AxisKey, pos: number }[], intervalMs: number): string {
  const interval = Math.round(clamp(Number.isFinite(intervalMs) ? intervalMs : 1, 1, 9999))
  const cmds: string[] = []
  for (const f of frames) {
    const def = AXIS_DEFS.find(d => d.key === f.axis)
    if (!def)
      continue
    const pos = Number.isFinite(f.pos) ? f.pos : 50
    const mag = Math.round(clamp(pos, 0, 100) / 100 * 9999)
    cmds.push(`${def.channel}${String(mag).padStart(4, '0')}I${interval}`)
  }
  return cmds.length ? `${cmds.join(' ')}\n` : ''
}
