import type { AxisConfig, AxisKey, AxisMove, PatternName } from './axes'
import { AXIS_KEYS } from './axes'

/** One axis in a preset: its speed as a multiple of the stroke's, its swing (%) and how far behind the stroke it starts (% of a cycle). */
type Part = readonly [axis: AxisKey, ratio: number, depth: number, phase: number]

/**
 * A preset is a list of layers. A layer plays its first option whose axes are all on and
 * adds nothing when none is, so a preset degrades to the axes the user has switched on.
 */
type Layer = readonly (readonly Part[])[]

const CIRCLE_ROLL_PITCH: Layer = [[['roll', 0.5, 35, 0], ['pitch', 0.5, 35, 25]]]

const PRESETS: Record<PatternName, readonly Layer[]> = {
  circle: [[
    [['roll', 0.5, 35, 0], ['pitch', 0.5, 35, 25]],
    [['surge', 0.5, 30, 0], ['sway', 0.5, 30, 25]],
  ]],
  figure8: [[
    [['sway', 0.5, 30, 0], ['surge', 1, 30, 25]],
    [['roll', 0.5, 35, 0], ['pitch', 1, 35, 25]],
  ]],
  rock: [[
    [['pitch', 1, 35, 0]],
    [['roll', 1, 35, 0]],
  ]],
  swirl: [
    [[['twist', 0.25, 40, 0]]],
    CIRCLE_ROLL_PITCH,
  ],
}

/** The moves a named pattern is made of, for the axes that are on. Limits are the session's to apply. */
export function expandPattern(name: PatternName | 'off', cfg: AxisConfig): AxisMove[] {
  if (name === 'off')
    return AXIS_KEYS.filter(axis => cfg[axis].on).map(axis => ({ kind: 'axis', axis, still: true }))

  return PRESETS[name].flatMap((layer) => {
    const parts = layer.find(option => option.every(([axis]) => cfg[axis].on)) ?? []
    return parts.map(([axis, ratio, depth, phase]): AxisMove =>
      ({ kind: 'axis', axis, ratio, depth, pos: 50, shape: 'sine', phase }))
  })
}
