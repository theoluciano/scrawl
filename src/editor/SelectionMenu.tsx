import { useEffect, useRef, useState } from 'react'
import { Copy, Frame, Grid2X2X, Group, Minus, Palette, Plus, Trash2 } from 'lucide-react'
import { useStore } from '../store/useStore'
import { FRAME_CHROME } from '../model/palette'
import { COLOR_SWATCHES } from '../canvas/color'
import { BODY_FONT_PX } from '../canvas/constants'

/** T-shirt font sizes for text elements; the +/- buttons step through these.
 *  "S" equals BODY_FONT_PX so a text block can match input/button text. */
const FONT_SIZES = [
  { label: 'XS', px: 12 },
  { label: 'S', px: BODY_FONT_PX },
  { label: 'M', px: 16 },
  { label: 'L', px: 24 },
  { label: 'XL', px: 40 },
  { label: '2XL', px: 64 },
]
const DEFAULT_FONT_PX = 16

/** Index of the scale step nearest a given px size (text saved before this scale existed). */
function sizeIndexFor(px: number): number {
  let best = 0
  for (let i = 1; i < FONT_SIZES.length; i++) {
    if (Math.abs(FONT_SIZES[i].px - px) < Math.abs(FONT_SIZES[best].px - px)) best = i
  }
  return best
}

/**
 * Floating contextual menu anchored above the current selection.
 * Holds per-kind actions (frame toggle for artboards) plus actions
 * that apply to any selection (duplicate, delete).
 */
export function SelectionMenu() {
  const doc = useStore((s) => s.doc)
  const selectedIds = useStore((s) => s.selectedIds)
  const camera = useStore((s) => s.camera)
  const viewport = useStore((s) => s.viewport)
  const editingId = useStore((s) => s.editingId)
  const activeTool = useStore((s) => s.activeTool)
  const interacting = useStore((s) => s.interacting)
  const { pushHistory, updateNodes, duplicateSelected, deleteSelected, group, ungroup } =
    useStore.getState()
  const [colorOpen, setColorOpen] = useState(false)
  const colorRef = useRef<HTMLDivElement>(null)

  useEffect(() => {
    if (!colorOpen) return
    const onPointerDown = (e: PointerEvent) => {
      if (!colorRef.current?.contains(e.target as Node)) setColorOpen(false)
    }
    window.addEventListener('pointerdown', onPointerDown)
    return () => window.removeEventListener('pointerdown', onPointerDown)
  }, [colorOpen])

  if (!selectedIds.length || editingId || activeTool || interacting) return null

  const sel = new Set(selectedIds)
  const artboards = doc.artboards.filter((a) => sel.has(a.id))
  const elements = doc.elements.filter((e) => sel.has(e.id))
  const nodes = [...artboards, ...elements]
  if (!nodes.length) return null

  // A pasted bitmap draws its own pixels, so a color has nothing to tint: the swatches
  // only show when at least one selected element can actually take one.
  const colorable = elements.filter((e) => !(e.kind === 'image' && e.src))

  // Group when 2+ elements aren't already a single group; ungroup when any is grouped.
  const groupIds = new Set(elements.map((e) => e.groupId))
  const allOneGroup = elements.length >= 2 && groupIds.size === 1 && !groupIds.has(undefined)
  const showGroup = elements.length >= 2 && !allOneGroup
  const showUngroup = elements.some((e) => e.groupId)

  // T-shirt font-size stepper: shown only when every selected node is a text element.
  const textEls = elements.filter((e) => e.kind === 'text')
  const showFontSize = textEls.length > 0 && textEls.length === nodes.length
  const indices = textEls.map((e) => sizeIndexFor(e.fontSize ?? DEFAULT_FONT_PX))
  const sizeLabel =
    indices.length && indices.every((i) => i === indices[0]) ? FONT_SIZES[indices[0]].label : '–'
  const canShrink = indices.some((i) => i > 0)
  const canGrow = indices.some((i) => i < FONT_SIZES.length - 1)

  function bumpFont(delta: number) {
    pushHistory()
    updateNodes(
      textEls.map((e) => {
        const next = Math.max(
          0,
          Math.min(FONT_SIZES.length - 1, sizeIndexFor(e.fontSize ?? DEFAULT_FONT_PX) + delta),
        )
        return { id: e.id, patch: { fontSize: FONT_SIZES[next].px } }
      }),
    )
  }

  // Anchor above the selection, clearing each artboard's chrome + name label.
  let minX = Infinity
  let maxX = -Infinity
  let minY = Infinity
  for (const a of artboards) {
    const chromeTop = a.showFrame === false ? 0 : FRAME_CHROME[a.frame].top
    minY = Math.min(minY, a.y - chromeTop - 26)
    minX = Math.min(minX, a.x)
    maxX = Math.max(maxX, a.x + a.w)
  }
  for (const e of elements) {
    minY = Math.min(minY, e.y)
    minX = Math.min(minX, e.x)
    maxX = Math.max(maxX, e.x + e.w)
  }

  const x = ((minX + maxX) / 2) * camera.zoom + camera.x
  const y = minY * camera.zoom + camera.y - 14
  const left = Math.min(Math.max(x, 80), Math.max(80, viewport.w - 80))
  const top = Math.min(Math.max(y, 72), Math.max(72, viewport.h - 16))

  const singleArtboard = artboards.length === 1 && elements.length === 0 ? artboards[0] : null
  const frameOn = singleArtboard ? singleArtboard.showFrame !== false : false

  function toggleFrame() {
    if (!singleArtboard) return
    pushHistory()
    updateNodes([{ id: singleArtboard.id, patch: { showFrame: !frameOn } }])
  }

  function applyColor(value: string) {
    pushHistory()
    updateNodes(colorable.map((e) => ({ id: e.id, patch: { color: value } })))
    setColorOpen(false)
  }

  return (
    <div className="selection-menu panel" style={{ left, top }}>
      {singleArtboard && (
        <>
          <button
            className={`icon-btn tip-top ${frameOn ? 'menu-active' : ''}`}
            data-tip={frameOn ? 'Hide device frame' : 'Show device frame'}
            aria-label={frameOn ? 'Hide device frame' : 'Show device frame'}
            onClick={toggleFrame}
          >
            <Frame size={15} />
          </button>
          <div className="menu-divider" />
        </>
      )}
      {showFontSize && (
        <>
          <button
            className="icon-btn tip-top"
            data-tip="Smaller text"
            aria-label="Decrease font size"
            onClick={() => bumpFont(-1)}
            disabled={!canShrink}
          >
            <Minus size={15} />
          </button>
          <span className="font-size-label">{sizeLabel}</span>
          <button
            className="icon-btn tip-top"
            data-tip="Larger text"
            aria-label="Increase font size"
            onClick={() => bumpFont(1)}
            disabled={!canGrow}
          >
            <Plus size={15} />
          </button>
          <div className="menu-divider" />
        </>
      )}
      {colorable.length > 0 && (
        <>
          <div className="toolbar-frames" ref={colorRef}>
            <button
              className={`icon-btn tip-top ${colorOpen ? 'menu-active' : ''}`}
              data-tip={colorOpen ? undefined : 'Color'}
              aria-label="Color"
              onClick={() => setColorOpen((o) => !o)}
            >
              <Palette size={15} />
            </button>
            {colorOpen && (
              <div className="color-popover panel">
                <div className="popover-title">Color</div>
                <div className="color-swatches">
                  {COLOR_SWATCHES.map((swatch) => {
                    const active = colorable.every((e) => e.color === swatch.value)
                    return (
                      <button
                        key={swatch.value}
                        className={`color-swatch ${active ? 'active' : ''}`}
                        style={{ background: swatch.value }}
                        title={swatch.label}
                        aria-label={swatch.label}
                        onClick={() => applyColor(swatch.value)}
                      />
                    )
                  })}
                </div>
              </div>
            )}
          </div>
          <div className="menu-divider" />
        </>
      )}
      {(showGroup || showUngroup) && (
        <>
          {showGroup && (
            <button
              className="icon-btn tip-top"
              data-tip="Group (⌘G)"
              aria-label="Group"
              onClick={group}
            >
              <Group size={15} />
            </button>
          )}
          {showUngroup && (
            <button
              className="icon-btn tip-top"
              data-tip="Ungroup (⌘⇧G)"
              aria-label="Ungroup"
              onClick={ungroup}
            >
              <Grid2X2X size={15} />
            </button>
          )}
          <div className="menu-divider" />
        </>
      )}
      <button
        className="icon-btn tip-top"
        data-tip="Duplicate"
        aria-label="Duplicate"
        onClick={duplicateSelected}
      >
        <Copy size={15} />
      </button>
      <button
        className="icon-btn danger tip-top"
        data-tip="Delete"
        aria-label="Delete"
        onClick={deleteSelected}
      >
        <Trash2 size={15} />
      </button>
    </div>
  )
}
