import type { Shape } from './tags'

// A leaf module: tags.ts imports values from here, so nothing here may import values back.
const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v))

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
  /** Only the SR6 has it: the OSR2 has no such axis. */
  sr6Only: boolean
}

export const AXIS_DEFS: readonly AxisDef[] = [
  { key: 'twist', channel: 'R0', label: 'Twist', rotary: true, sr6Only: false },
  { key: 'roll', channel: 'R1', label: 'Roll', rotary: true, sr6Only: false },
  { key: 'pitch', channel: 'R2', label: 'Pitch', rotary: true, sr6Only: false },
  { key: 'surge', channel: 'L1', label: 'Surge', rotary: false, sr6Only: true },
  { key: 'sway', channel: 'L2', label: 'Sway', rotary: false, sr6Only: true },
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

/** The device the axes are for: the OSR2 has stroke, twist, roll and pitch, the SR6 also surge and sway. */
export type DeviceModel = 'OSR2' | 'SR6'
export const DEVICE_MODELS: readonly DeviceModel[] = ['OSR2', 'SR6']
export const DEFAULT_DEVICE_MODEL: DeviceModel = 'SR6'

export const axisOnModel = (key: AxisKey, model: DeviceModel): boolean =>
  model === 'SR6' || !AXIS_DEFS.find(d => d.key === key)?.sr6Only

/** The model comes from storage: anything but a known OSR2 is the default. */
export const sanitizeDeviceModel = (raw: unknown): DeviceModel => raw === 'OSR2' ? 'OSR2' : DEFAULT_DEVICE_MODEL

/** A copy in which an axis the model lacks is off, so it is treated like an axis the user switched off. Limits stay as they are. */
export function modelAxisConfig(cfg: AxisConfig, model: DeviceModel): AxisConfig {
  const out = { ...cfg }
  for (const k of AXIS_KEYS) {
    if (!axisOnModel(k, model))
      out[k] = { ...cfg[k], on: false }
  }
  return out
}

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

const finite = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v)

/** The axes' states after her moves, held to what the user allows per axis. Does not mutate `prev`. */
export function applyAxisMoves(prev: AxisStates, moves: AxisMove[], cfg: AxisConfig): { states: AxisStates, changed: AxisKey[] } {
  const states = { ...prev }
  for (const m of moves) {
    if (m.kind !== 'axis' || cfg[m.axis]?.on !== true)
      continue
    const lim = cfg[m.axis]
    const s = { ...states[m.axis] }
    if (m.still) {
      s.spm = 0
      s.ratio = null
    }
    else {
      if (finite(m.spm)) {
        s.spm = clamp(m.spm, 0, lim.maxSpm)
        s.ratio = null
      }
      if (finite(m.ratio))
        s.ratio = clamp(m.ratio, 0, 4)
    }
    if (finite(m.depth))
      s.depth = clamp(m.depth, lim.minDepth, lim.maxDepth)
    if (finite(m.pos))
      s.pos = clamp(m.pos, 0, 100)
    if (m.shape)
      s.shape = m.shape
    if (finite(m.phase))
      s.phase = ((m.phase % 100) + 100) % 100
    // The state starts with a default swing the user's limits may forbid, so any move pulls it in; the swing also must not run past either end.
    s.depth = clamp(s.depth, lim.minDepth, lim.maxDepth)
    s.pos = clamp(s.pos, s.depth / 2, 100 - s.depth / 2)
    states[m.axis] = s
  }
  const changed = AXIS_KEYS.filter(k => (Object.keys(states[k]) as (keyof AxisState)[]).some(f => states[k][f] !== prev[k][f]))
  return { states, changed }
}

/** The speed an axis actually runs at: a ratio follows the stroke, and the user's limit always wins. */
export function effectiveSpm(state: AxisState, strokeSpm: number, limits: AxisLimits): number {
  const spm = state.ratio != null ? state.ratio * strokeSpm : state.spm
  // NaN passes through clamp and is not 0 downstream, so anything unusable means still.
  if (!finite(spm) || !finite(limits.maxSpm))
    return 0
  return Math.round(clamp(spm, 0, limits.maxSpm) * 10) / 10
}

/** Settings come from storage and may hold anything: keep what is valid, default the rest. */
export function sanitizeAxisConfig(raw: unknown): AxisConfig {
  const out = defaultAxisConfig()
  if (typeof raw !== 'object' || raw === null)
    return out
  const num = (v: unknown, hi: number, def: number) => finite(v) ? clamp(v, 0, hi) : def
  for (const k of AXIS_KEYS) {
    const r = (raw as Record<string, unknown>)[k]
    if (typeof r !== 'object' || r === null)
      continue
    const l = r as Record<string, unknown>
    const d = DEFAULT_AXIS_LIMITS
    const a = num(l.minDepth, 100, d.minDepth)
    const b = num(l.maxDepth, 100, d.maxDepth)
    out[k] = { on: l.on === true, maxSpm: num(l.maxSpm, 200, d.maxSpm), minDepth: Math.min(a, b), maxDepth: Math.max(a, b) }
  }
  return out
}
