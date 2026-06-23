import type { FrameKind, WFKind } from './types'

export interface ElementSpec {
  label: string
  kind: WFKind
  w: number
  h: number
  defaultLabel?: string
  /** Icon name for icon elements. */
  icon?: string
}

/** Spec for placing a specific icon (picked from the icon flyout). */
export function iconSpec(icon: string): ElementSpec {
  return { label: 'Icon', kind: 'icon', w: 48, h: 48, icon }
}

export interface FrameSpec {
  label: string
  frame: FrameKind
  w: number
  h: number
}

export const FRAME_SPECS: FrameSpec[] = [
  { label: 'Mobile', frame: 'mobile', w: 375, h: 812 },
  { label: 'Desktop', frame: 'desktop', w: 1440, h: 900 },
  { label: 'Browser', frame: 'browser', w: 1280, h: 800 },
]

/**
 * How far each frame's device chrome (bezel, stand, browser bar) extends beyond
 * the artboard's content rect. Used to keep fit/export from clipping the frame.
 */
export const FRAME_CHROME: Record<FrameKind, { top: number; right: number; bottom: number; left: number }> = {
  mobile: { top: 12, right: 15, bottom: 12, left: 15 },
  desktop: { top: 14, right: 14, bottom: 62, left: 14 },
  browser: { top: 44, right: 0, bottom: 0, left: 0 },
}

export interface ElementGroup {
  group: string
  items: ElementSpec[]
}

/** Basic shapes, offered in a flyout on the shape tool. */
export const SHAPE_SPECS: ElementSpec[] = [
  { label: 'Box', kind: 'box', w: 160, h: 100 },
  { label: 'Circle', kind: 'circle', w: 120, h: 120 },
  { label: 'Triangle', kind: 'triangle', w: 140, h: 120 },
  { label: 'Diamond', kind: 'diamond', w: 130, h: 130 },
]

export const ELEMENT_GROUPS: ElementGroup[] = [
  {
    group: 'Basics',
    items: [
      { label: 'Text', kind: 'text', w: 160, h: 24, defaultLabel: 'Text' },
      { label: 'Image', kind: 'image', w: 200, h: 140 },
    ],
  },
  {
    group: 'Form',
    items: [
      { label: 'Button', kind: 'button', w: 120, h: 40, defaultLabel: 'Button' },
      { label: 'Input', kind: 'input', w: 220, h: 40 },
      { label: 'Text area', kind: 'textarea', w: 220, h: 100 },
      { label: 'Checkbox', kind: 'checkbox', w: 160, h: 24, defaultLabel: 'Checkbox' },
      { label: 'Radio', kind: 'radio', w: 160, h: 24, defaultLabel: 'Option' },
      { label: 'Dropdown', kind: 'dropdown', w: 220, h: 40 },
      { label: 'Toggle', kind: 'toggle', w: 48, h: 26 },
    ],
  },
]

/**
 * The freehand pen. Lives outside ELEMENT_GROUPS because it sits in its own slot
 * at the top of the toolbar (under Select). w/h are unused — a click without
 * dragging draws nothing; the box is derived from the stroke when committed.
 */
export const PEN_SPEC: ElementSpec = { label: 'Pen', kind: 'drawing', w: 0, h: 0 }
