import { useEffect, useRef, type CSSProperties } from 'react'
import type { Camera, ScrawlElement } from '../model/types'
import { ACCENT, FILL, FONT, TEXT } from './constants'
import { readableText } from './color'

/**
 * Per-kind text placement, mirroring how ElementShapes draws each label so the
 * editor caret lands exactly where the text renders (not the node's top-left).
 */
function kindStyle(el: ScrawlElement, z: number): CSSProperties {
  switch (el.kind) {
    case 'text':
      return { padding: `${2 * z}px ${2 * z}px`, lineHeight: 1.4 }
    case 'input': {
      const c = readableText(el.color ?? FILL)
      return { padding: `0 ${10 * z}px`, lineHeight: `${el.h * z}px`, color: c, caretColor: c }
    }
    case 'textarea': {
      const c = readableText(el.color ?? FILL)
      return { padding: `${8 * z}px ${10 * z}px`, lineHeight: 1.4, color: c, caretColor: c }
    }
    case 'dropdown': {
      const c = readableText(el.color ?? FILL)
      return { padding: `0 ${34 * z}px 0 ${10 * z}px`, lineHeight: `${el.h * z}px`, color: c, caretColor: c }
    }
    case 'button': {
      const c = readableText(el.color ?? ACCENT)
      return {
        padding: 0,
        lineHeight: `${el.h * z}px`,
        textAlign: 'center',
        color: c,
        caretColor: c,
        fontWeight: 500,
      }
    }
    case 'checkbox':
    case 'radio':
      return { padding: `0 ${8 * z}px 0 ${24 * z}px`, lineHeight: `${el.h * z}px` }
    default:
      return { padding: `0 ${8 * z}px`, lineHeight: `${el.h * z}px` }
  }
}

/** Placeholder shown while the label is empty, matching the rendered element. */
function placeholderFor(el: ScrawlElement): string {
  switch (el.kind) {
    case 'text':
      return 'Text'
    case 'input':
    case 'textarea':
      return 'Placeholder'
    case 'dropdown':
      return 'Select…'
    case 'button':
      return 'Button'
    case 'checkbox':
      return 'Checkbox'
    case 'radio':
      return 'Option'
    default:
      return ''
  }
}

/** An HTML overlay for editing an element's label, positioned over the Konva node. */
export function LabelEditor({
  el,
  camera,
  onChange,
  onDone,
}: {
  el: ScrawlElement
  camera: Camera
  onChange: (value: string) => void
  onDone: () => void
}) {
  const ref = useRef<HTMLTextAreaElement>(null)
  const isText = el.kind === 'text'
  const multiline = el.kind === 'text' || el.kind === 'textarea'

  useEffect(() => {
    const t = ref.current
    if (t) {
      t.focus()
      t.select()
    }
  }, [])

  // Text elements spill below their box rather than clip, so grow the editor to
  // fit content while typing — keeps the caret/text aligned with what renders.
  useEffect(() => {
    const t = ref.current
    if (t && isText) {
      t.style.height = 'auto'
      t.style.height = `${t.scrollHeight}px`
    }
  }, [el.label, isText, camera.zoom])

  return (
    <textarea
      ref={ref}
      value={el.label}
      placeholder={placeholderFor(el)}
      onChange={(e) => onChange(e.target.value)}
      onBlur={onDone}
      onKeyDown={(e) => {
        if (e.key === 'Escape') {
          e.preventDefault()
          onDone()
        }
        if (e.key === 'Enter' && !e.shiftKey && !multiline) {
          e.preventDefault()
          onDone()
        }
      }}
      style={{
        position: 'absolute',
        left: el.x * camera.zoom + camera.x,
        top: el.y * camera.zoom + camera.y,
        width: el.w * camera.zoom,
        height: el.h * camera.zoom,
        minHeight: el.h * camera.zoom,
        fontSize: (el.fontSize ?? 16) * camera.zoom,
        fontFamily: FONT,
        border: 'none',
        boxSizing: 'border-box',
        resize: 'none',
        outline: 'none',
        overflow: 'hidden',
        whiteSpace: multiline ? 'pre-wrap' : 'nowrap',
        background: 'transparent',
        color: TEXT,
        zIndex: 10,
        ...kindStyle(el, camera.zoom),
      }}
    />
  )
}
