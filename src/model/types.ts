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
