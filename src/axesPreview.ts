import type { AxisLimits } from './axes'

type Limits = Pick<AxisLimits, 'maxSpm' | 'minDepth' | 'maxDepth'>

/** Where every axis swings around in the preview, % of its range. */
export const PREVIEW_CENTRE = 50

export interface PreviewPose {
  /** Where the axis is at time t when it runs at its fastest speed and widest swing, % of its range. */
  pos: number
}

// Limits come from saved user config: a bad value must draw as "not moving", never throw or leave the box.
const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v))
const safe = (v: number) => Number.isFinite(v) && v > 0 ? v : 0
const depths = (limits: Limits) => {
  const a = clamp(safe(limits.minDepth), 0, 100)
  const b = clamp(safe(limits.maxDepth), 0, 100)
  return { min: Math.min(a, b), max: Math.max(a, b) }
}

export function previewPose(limits: Limits, tSec: number): PreviewPose {
  const { max } = depths(limits)
  const t = Number.isFinite(tSec) ? tSec : 0
  const pos = PREVIEW_CENTRE + (max / 2) * Math.sin(2 * Math.PI * t * safe(limits.maxSpm) / 60)
  return { pos: clamp(pos, 0, 100) }
}

export function previewSummary(label: string, limits: Limits): string {
  const spm = Math.round(safe(limits.maxSpm))
  if (spm <= 0)
    return `${label}: stays still (fastest speed is 0).`
  const { min, max } = depths(limits)
  const lo = Math.round(min)
  const hi = Math.round(max)
  const swing = lo === hi ? `swings ${hi}%` : `swings between ${lo}% and ${hi}%`
  return `${label}: ${swing} of its range, up to ${spm} ${spm === 1 ? 'cycle' : 'cycles'} a minute.`
}
