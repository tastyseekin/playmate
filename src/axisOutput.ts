import type { AxisKey } from './axes'
import type { Shape } from './tags'
import type { MotionControl, PluginContext } from './types'
import { AXIS_DEFS } from './axes'

/** One extra axis's move; already clamped to the user's limits by the caller, never widened here. */
export interface AxisTarget {
  /** Cycles per minute. */
  spm: number
  /** Swing, % of the axis range (0-100). */
  depth: number
  /** Middle of the swing, % from the bottom (0-100). */
  pos: number
  shape: Shape
  /** Where in its cycle it starts, % of a cycle (0-100). */
  phase: number
}

/** The one place extra-axis positions leave playmate. */
export interface AxisOutput {
  /** False when the host can't drive extra axes. */
  readonly available: boolean
  /** The host lists this axis among the ones it lets her drive now; only meaningful while `available`. */
  canDrive: (axis: AxisKey) => boolean
  /** Run this axis like that. */
  set: (axis: AxisKey, t: AxisTarget) => void
  /** Bring this axis to centre and keep it still. */
  still: (axis: AxisKey) => void
  /** Still every axis that was set, at once. */
  stopAll: () => void
  /** Hand everything back (after stopAll) and forget; later calls do nothing. */
  release: () => void
}

/** For a playhound without the axis API: the UI then says it needs a newer one. */
export class NullAxisOutput implements AxisOutput {
  readonly available = false
  canDrive(): boolean {
    return false
  }

  set(): void {}
  still(): void {}
  stopAll(): void {}
  release(): void {}
}

export interface AxisCall {
  op: 'set' | 'still' | 'stopAll' | 'release'
  axis?: AxisKey
  target?: AxisTarget
}

/** Test double: logs every call in order and tracks which axes are running. */
export class RecordingAxisOutput implements AxisOutput {
  readonly available: boolean
  readonly calls: AxisCall[] = []
  readonly running = new Set<AxisKey>()
  private released = false

  constructor(opts: { available?: boolean } = {}) {
    this.available = opts.available ?? true
  }

  canDrive(): boolean {
    return true
  }

  set(axis: AxisKey, target: AxisTarget): void {
    if (this.released)
      return
    this.calls.push({ op: 'set', axis, target })
    this.running.add(axis)
  }

  still(axis: AxisKey): void {
    if (this.released)
      return
    this.calls.push({ op: 'still', axis })
    this.running.delete(axis)
  }

  stopAll(): void {
    if (this.released)
      return
    this.calls.push({ op: 'stopAll' })
    this.running.clear()
  }

  release(): void {
    if (this.released)
      return
    this.calls.push({ op: 'release' })
    this.running.clear()
    this.released = true
  }
}

type HostCtx = Pick<PluginContext, 'motion' | 'log'>

/**
 * Drives the extra axes through the host's per-axis control. The host decides
 * which channels exist right now and applies range, invert, speed ceiling, knob,
 * panic and ramps itself; this only translates units and keeps a control held.
 */
export class HostAxisOutput implements AxisOutput {
  private control: MotionControl | null = null
  private released = false
  /** The host handed out a control without axes: it contradicts its own readout, so stay out. */
  private broken = false

  constructor(private ctx: HostCtx) {}

  get available(): boolean {
    return !this.released && !this.broken && this.listed().length > 0
  }

  canDrive(axis: AxisKey): boolean {
    const channel = channelOf(axis)
    return !!channel && this.listed().includes(channel)
  }

  set(axis: AxisKey, t: AxisTarget): void {
    const channel = channelOf(axis)
    if (!channel)
      return
    // `ratio` is never sent: it needs the stroke, which this control doesn't hold; the speed is absolute.
    this.use('set', c => c.set(channel, { spm: t.spm, depth: t.depth / 100, center: t.pos / 100, shape: t.shape, phase: t.phase / 100 }), true)
  }

  still(axis: AxisKey): void {
    const channel = channelOf(axis)
    if (channel)
      this.use('still', c => c.still(channel), false)
  }

  stopAll(): void {
    this.use('stopAll', c => c.stopAll(), false)
  }

  release(): void {
    if (this.released)
      return
    this.released = true
    const held = this.control
    this.control = null
    if (held)
      this.call('release', () => held.release())
  }

  /** The channels the host lets a plugin drive now. Polled every second, so a failing readout is not logged. */
  private listed(): string[] {
    try {
      const axes = this.ctx.motion.readout().axes
      return Array.isArray(axes) ? axes.filter(c => typeof c === 'string') : []
    }
    catch {
      return []
    }
  }

  /** Run `fn` on the held axes; only `set` may take them, and only while the host lists axes: an old host would hand the stroke over instead. */
  private use(what: string, fn: (axes: NonNullable<MotionControl['axes']>) => void, mayTake: boolean): void {
    if (this.released || this.broken)
      return
    if (this.control && !this.control.active)
      this.control = null
    if (!this.control) {
      if (!mayTake || !this.available)
        return
      const got = this.call('take', () => this.ctx.motion.take({ stroke: false })) ?? null
      if (got && !got.axes) {
        this.broken = true
        this.call('release', () => got.release())
      }
      else {
        this.control = got
      }
    }
    const axes = this.control?.axes
    if (axes)
      this.call(what, () => fn(axes))
  }

  private call<T>(what: string, fn: () => T): T | undefined {
    try {
      return fn()
    }
    catch (e) {
      this.ctx.log(`axis host ${what} failed`, e)
    }
  }
}

const channelOf = (axis: AxisKey) => AXIS_DEFS.find(d => d.key === axis)?.channel

export function createAxisOutput(ctx: Pick<PluginContext, 'motion' | 'log'>): AxisOutput {
  return typeof ctx.motion?.readout === 'function' && typeof ctx.motion.take === 'function' ? new HostAxisOutput(ctx) : new NullAxisOutput()
}

/** A failing host call must never get in the way of stopping: errors are logged and swallowed here, for every call site at once. */
export function guardedOutput(out: AxisOutput, log: (...a: unknown[]) => void): AxisOutput {
  const attempt = (what: string, fn: () => void) => {
    try {
      fn()
    }
    catch (e) {
      log(`axis output ${what} failed`, e)
    }
  }
  return {
    // Read through, not copied: the host can gain or lose the axes at any time.
    get available() {
      try {
        return out.available
      }
      catch {
        return false
      }
    },
    canDrive: (axis) => {
      try {
        return out.canDrive(axis)
      }
      catch {
        return false
      }
    },
    set: (axis, t) => attempt('set', () => out.set(axis, t)),
    still: axis => attempt('still', () => out.still(axis)),
    stopAll: () => attempt('stopAll', () => out.stopAll()),
    release: () => attempt('release', () => out.release()),
  }
}
