export type WFKind =
  | 'box'
  | 'circle'
  | 'triangle'
  | 'diamond'
  | 'text'
  | 'image'
  | 'button'
  | 'input'
  | 'textarea'
  | 'checkbox'
  | 'radio'
  | 'dropdown'
  | 'toggle'
  | 'icon'
  | 'drawing'

export type FrameKind = 'mobile' | 'desktop' | 'browser'

/** A low-fi UI element on the canvas (absolute world coordinates). */
export interface ScrawlElement {
  id: string
  kind: WFKind
  x: number
  y: number
  w: number
  h: number
  label: string
  /** Whether a toggle element is switched on (default false). */
  on?: boolean
  /** Icon name (from SCRAWL_ICONS) for icon elements. */
  icon?: string
  /** Font size in px for text elements (default 14). */
  fontSize?: number
  /** User-chosen grayscale override; interpreted per-kind (background fill vs. text/icon color). */
  color?: string
  /**
   * Freehand stroke path for 'drawing' elements: a flat [x0,y0,x1,y1,…] list of
   * points normalized to [0,1] within the element's box, so the stroke moves,
   * resizes, and snaps like any other element (stroke width stays constant).
   */
  points?: number[]
  /**
   * Bitmap contents for an 'image' element, as a self-contained data URL (pasted from
   * the clipboard). Absent = the low-fi crossed-box placeholder. Documents travel as
   * one JSON blob, so the bytes live inline; see canvas/bitmap.ts for the size limits.
   */
  src?: string
  /** Elements sharing a groupId form a single-level group; absent = ungrouped. */
  groupId?: string
}

/** An artboard/screen frame (drawn behind elements; purely visual in v1). */
export interface Artboard {
  id: string
  name: string
  frame: FrameKind
  x: number
  y: number
  w: number
  h: number
  /** Draw the realistic device chrome around the content rect (default true). */
  showFrame?: boolean
}

export interface ScrawlDocument {
  schemaVersion: 2
  title: string
  updatedAt: string
  artboards: Artboard[]
  /** Order = z-order; later items render on top. */
  elements: ScrawlElement[]
}

export type Camera = { x: number; y: number; zoom: number }
