import { SNAP_THRESHOLD } from './constants'

export interface Bounds {
  x: number
  y: number
  w: number
  h: number
}

export interface SnapResult {
  x: number
  y: number
  vline: number | null
  hline: number | null
}

/**
 * Snap a moving box to other boxes' edges and centers. Returns the adjusted
 * top-left position and any guide lines to draw (world coordinates).
 * `threshold` should be passed in world units (i.e. screen px / zoom).
 */
export function snapBounds(moving: Bounds, others: Bounds[], threshold = SNAP_THRESHOLD): SnapResult {
  const movX = [moving.x, moving.x + moving.w / 2, moving.x + moving.w]
  const movY = [moving.y, moving.y + moving.h / 2, moving.y + moving.h]

  let bestDX = 0
  let bestDistX = threshold + 0.0001
  let vline: number | null = null
  let bestDY = 0
  let bestDistY = threshold + 0.0001
  let hline: number | null = null

  for (const o of others) {
    const targetsX = [o.x, o.x + o.w / 2, o.x + o.w]
    const targetsY = [o.y, o.y + o.h / 2, o.y + o.h]

    for (const me of movX) {
      for (const t of targetsX) {
        const dist = Math.abs(t - me)
        if (dist < bestDistX) {
          bestDistX = dist
          bestDX = t - me
          vline = t
        }
      }
    }
    for (const me of movY) {
      for (const t of targetsY) {
        const dist = Math.abs(t - me)
        if (dist < bestDistY) {
          bestDistY = dist
          bestDY = t - me
          hline = t
        }
      }
    }
  }

  return {
    x: moving.x + bestDX,
    y: moving.y + bestDY,
    vline,
    hline,
  }
}
