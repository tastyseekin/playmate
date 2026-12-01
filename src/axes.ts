import type { Shape } from './tags'

/**
 * The extra axes she can move besides the stroke (L0), by name.
 * Shared types and defaults: the pure logic lives next to them as it is added
 * (limits, patterns), the session applies it and the panel edits the config.
 */
export const AXIS_KEYS = ['twist', 'roll', 'pitch', 'surge', 'sway'] as const
export type AxisKey = typeof AXIS_KEYS[number]

export interface AxisDef {
  key: AxisKey
  /** The TCode channel it drives. */
  channel: string
  label: string
  /** Rotation (twist, roll, pitch) as opposed to a linear axis. */
  rotary: boolean
}

export const AXIS_DEFS: readonly AxisDef[] = [
  { key: 'twist', channel: 'R0', label: 'Twist', rotary: true },
  { key: 'roll', channel: 'R1', label: 'Roll', rotary: true },
  { key: 'pitch', channel: 'R2', label: 'Pitch', rotary: true },
  { key: 'surge', channel: 'L1', label: 'Surge', rotary: false },
  { key: 'sway', channel: 'L2', label: 'Sway', rotary: false },
]

/** What the user allows on one axis (the stroke's equivalents are maxSpm, minDepth, maxDepth in Settings). */
export interface AxisLimits {
  /** Off until the user switches it on: playmate can't see which axes the device has. */
  on: boolean
  /** Fastest it may go, cycles per minute (one full there-and-back). */
  maxSpm: number
  /** Smallest swing, % of the axis range. */
  minDepth: number
  /** Largest swing, % of the axis range. */
  maxDepth: number
}

export type AxisConfig = Record<AxisKey, AxisLimits>

export const DEFAULT_AXIS_LIMITS: AxisLimits = { on: false, maxSpm: 30, minDepth: 10, maxDepth: 50 }

export const defaultAxisConfig = (): AxisConfig =>
  Object.fromEntries(AXIS_KEYS.map(k => [k, { ...DEFAULT_AXIS_LIMITS }])) as AxisConfig

/** What she last asked one axis to do. */
export interface AxisState {
  /** Cycles per minute, absolute. Ignored while `ratio` is set. */
  spm: number
  /** Follows the stroke's speed times this (0.5 = half as fast); null = use `spm`. */
  ratio: number | null
  /** Swing, % of the axis range. */
  depth: number
  /** Middle of the swing, % from the bottom. */
  pos: number
  shape: Shape
  /** Where in its cycle it starts relative to the stroke's, % of a cycle (25 = a quarter turn behind). */
  phase: number
}

export type AxisStates = Record<AxisKey, AxisState>

export const defaultAxisState = (): AxisState => ({ spm: 0, ratio: null, depth: 30, pos: 50, shape: 'sine', phase: 0 })

export const defaultAxisStates = (): AxisStates =>
  Object.fromEntries(AXIS_KEYS.map(k => [k, defaultAxisState()])) as AxisStates

/** Named combinations: a preset of per-axis speed ratio, swing and phase. */
export const PATTERNS = ['circle', 'figure8', 'rock', 'swirl'] as const
export type PatternName = typeof PATTERNS[number]

/** What the model writes for an extra axis; the parser makes these, the session applies them. */
export type AxisMove
  = | { kind: 'axis', axis: AxisKey, still?: boolean, spm?: number, ratio?: number, depth?: number, pos?: number, shape?: Shape, phase?: number }
    | { kind: 'pattern', name: PatternName | 'off' }
