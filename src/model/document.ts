import type { ScrawlDocument } from './types'
import { FRAME_CHROME } from './palette'

export const SCHEMA_VERSION = 2

export function newDocument(title = 'Untitled'): ScrawlDocument {
  return {
    schemaVersion: SCHEMA_VERSION,
    title,
    updatedAt: new Date().toISOString(),
    artboards: [],
    elements: [],
  }
}

/** Bounding box of all content (artboards incl. device chrome + elements), or null if empty. */
export function contentBounds(doc: ScrawlDocument): { x: number; y: number; w: number; h: number } | null {
  const boxes = [
    ...doc.artboards.map((a) => {
      const c = a.showFrame === false ? { top: 0, right: 0, bottom: 0, left: 0 } : FRAME_CHROME[a.frame]
      return { x: a.x - c.left, y: a.y - c.top, w: a.w + c.left + c.right, h: a.h + c.top + c.bottom }
    }),
    ...doc.elements,
  ]
  if (!boxes.length) return null
  let minX = Infinity
  let minY = Infinity
  let maxX = -Infinity
  let maxY = -Infinity
  for (const b of boxes) {
    minX = Math.min(minX, b.x)
    minY = Math.min(minY, b.y)
    maxX = Math.max(maxX, b.x + b.w)
    maxY = Math.max(maxY, b.y + b.h)
  }
  return { x: minX, y: minY, w: maxX - minX, h: maxY - minY }
}
