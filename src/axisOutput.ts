import type { AxisKey } from './axes'
import type { Shape } from './tags'
import type { PluginContext } from './types'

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

export function createAxisOutput(_ctx: PluginContext): AxisOutput {
  // The real implementation arrives with the playhound change that exposes the axes.
  return new NullAxisOutput()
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
    available: out.available,
    set: (axis, t) => attempt('set', () => out.set(axis, t)),
    still: axis => attempt('still', () => out.still(axis)),
    stopAll: () => attempt('stopAll', () => out.stopAll()),
    release: () => attempt('release', () => out.release()),
  }
}
