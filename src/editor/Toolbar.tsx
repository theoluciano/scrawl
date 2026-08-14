import { useEffect, useRef, useState } from 'react'
import {
  AppWindow,
  Circle,
  CircleDot,
  Diamond,
  Frame,
  Image,
  Monitor,
  MousePointer2,
  Pen,
  RectangleHorizontal,
  Smartphone,
  Smile,
  Square,
  SquareCheck,
  SquareChevronDown,
  TextCursorInput,
  ToggleLeft,
  Triangle,
  Type,
  WrapText,
  type LucideIcon,
} from 'lucide-react'
import { useStore } from '../store/useStore'
import { ELEMENT_GROUPS, FRAME_SPECS, PEN_SPEC, SHAPE_SPECS, iconSpec, type ElementSpec } from '../model/palette'
import { ICON_MAP, searchIcons } from '../canvas/icons'
import type { FrameKind, WFKind } from '../model/types'

/** Cap the rendered grid; the count line tells the user to narrow the search. */
const ICON_RESULT_LIMIT = 48

const ELEMENT_ICONS: Record<WFKind, LucideIcon> = {
  box: Square,
  circle: Circle,
  triangle: Triangle,
  diamond: Diamond,
  text: Type,
  image: Image,
  button: RectangleHorizontal,
  input: TextCursorInput,
  textarea: WrapText,
  checkbox: SquareCheck,
  radio: CircleDot,
  dropdown: SquareChevronDown,
  toggle: ToggleLeft,
  icon: Smile,
  drawing: Pen,
}

const SHAPE_KINDS = new Set(SHAPE_SPECS.map((s) => s.kind))

const FRAME_ICONS: Record<FrameKind, LucideIcon> = {
  mobile: Smartphone,
  desktop: Monitor,
  browser: AppWindow,
}

const ELEMENT_SHORTCUTS: Partial<Record<WFKind, string>> = { box: 'B', text: 'T', image: 'I', drawing: 'P' }

export function Toolbar() {
  const activeTool = useStore((s) => s.activeTool)
  const toolSuspended = useStore((s) => s.toolSuspended)
  const { setActiveTool } = useStore.getState()
  const [framesOpen, setFramesOpen] = useState(false)
  const [shapesOpen, setShapesOpen] = useState(false)
  const [iconsOpen, setIconsOpen] = useState(false)
  const [iconQuery, setIconQuery] = useState('')
  const [lastShape, setLastShape] = useState<ElementSpec>(SHAPE_SPECS[0])
  const [lastIcon, setLastIcon] = useState('home')
  const framesRef = useRef<HTMLDivElement>(null)
  const shapesRef = useRef<HTMLDivElement>(null)
  const iconsRef = useRef<HTMLDivElement>(null)

  useEffect(() => {
    if (!framesOpen && !shapesOpen && !iconsOpen) return
    const onPointerDown = (e: PointerEvent) => {
      if (!framesRef.current?.contains(e.target as Node)) setFramesOpen(false)
      if (!shapesRef.current?.contains(e.target as Node)) setShapesOpen(false)
      if (!iconsRef.current?.contains(e.target as Node)) setIconsOpen(false)
    }
    window.addEventListener('pointerdown', onPointerDown)
    return () => window.removeEventListener('pointerdown', onPointerDown)
  }, [framesOpen, shapesOpen, iconsOpen])

  const activeKind = activeTool?.type === 'element' ? activeTool.spec.kind : null
  const artboardArmed = activeTool?.type === 'artboard'
  const shapeArmed = activeKind != null && SHAPE_KINDS.has(activeKind)
  const ShapeTriggerIcon = ELEMENT_ICONS[shapeArmed && activeKind ? activeKind : lastShape.kind]
  const armedIconName = activeTool?.type === 'element' ? activeTool.spec.icon : undefined
  const IconTriggerIcon = ICON_MAP[armedIconName ?? lastIcon] ?? Smile

  const iconResults = searchIcons(iconQuery)
  const visibleIcons = iconResults.slice(0, ICON_RESULT_LIMIT)

  function armIcon(name: string) {
    setActiveTool({ type: 'element', spec: iconSpec(name) })
    setLastIcon(name)
    setIconsOpen(false)
  }

  return (
    <div className="toolbar panel">
      <button
        className={`tool-btn ${!activeTool || toolSuspended ? 'active' : ''}`}
        data-tip="Select (V)"
        onClick={() => setActiveTool(null)}
        aria-label="Select"
      >
        <MousePointer2 size={17} />
      </button>

      <button
        className={`tool-btn ${activeKind === 'drawing' && !toolSuspended ? 'active' : ''}`}
        data-tip="Pen (P)"
        onClick={() =>
          setActiveTool(activeKind === 'drawing' ? null : { type: 'element', spec: PEN_SPEC })
        }
        aria-label="Pen"
      >
        <Pen size={17} />
      </button>

      <div className="toolbar-divider" />

      <div className="toolbar-frames" ref={framesRef}>
        <button
          className={`tool-btn ${artboardArmed || framesOpen ? 'active' : ''}`}
          data-tip={framesOpen ? undefined : 'Artboards'}
          onClick={() => setFramesOpen((o) => !o)}
          aria-label="Artboards"
        >
          <Frame size={17} />
        </button>
        {framesOpen && (
          <div className="frames-popover panel">
            <div className="popover-title">Artboards</div>
            {FRAME_SPECS.map((spec) => {
              const Icon = FRAME_ICONS[spec.frame]
              const armed = artboardArmed && activeTool?.spec.frame === spec.frame
              return (
                <button
                  key={spec.frame}
                  className={`frame-item ${armed ? 'active' : ''}`}
                  onClick={() => {
                    setActiveTool({ type: 'artboard', spec })
                    setFramesOpen(false)
                  }}
                >
                  <Icon size={16} />
                  <span>{spec.label}</span>
                  <span className="frame-size">
                    {spec.w}×{spec.h}
                  </span>
                </button>
              )
            })}
          </div>
        )}
      </div>

      {ELEMENT_GROUPS.map((g) => (
        <div className="toolbar-group" key={g.group}>
          <div className="toolbar-divider" />
          {g.group === 'Basics' && (
            <div className="toolbar-frames" ref={shapesRef}>
              <button
                className={`tool-btn ${shapeArmed || shapesOpen ? 'active' : ''}`}
                data-tip={shapesOpen ? undefined : 'Shapes (B)'}
                onClick={() => setShapesOpen((o) => !o)}
                aria-label="Shapes"
              >
                <ShapeTriggerIcon size={17} />
              </button>
              {shapesOpen && (
                <div className="frames-popover panel shapes-popover">
                  <div className="popover-title">Shapes</div>
                  {SHAPE_SPECS.map((spec) => {
                    const Icon = ELEMENT_ICONS[spec.kind]
                    return (
                      <button
                        key={spec.kind}
                        className={`frame-item ${activeKind === spec.kind ? 'active' : ''}`}
                        onClick={() => {
                          setActiveTool({ type: 'element', spec })
                          setLastShape(spec)
                          setShapesOpen(false)
                        }}
                      >
                        <Icon size={16} />
                        <span>{spec.label}</span>
                      </button>
                    )
                  })}
                </div>
              )}
            </div>
          )}
          {g.items.map((item) => {
            const Icon = ELEMENT_ICONS[item.kind]
            const shortcut = ELEMENT_SHORTCUTS[item.kind]
            return (
              <button
                key={item.kind}
                className={`tool-btn ${activeKind === item.kind ? 'active' : ''}`}
                data-tip={shortcut ? `${item.label} (${shortcut})` : item.label}
                onClick={() =>
                  setActiveTool(
                    activeKind === item.kind ? null : { type: 'element', spec: item },
                  )
                }
                aria-label={item.label}
              >
                <Icon size={17} />
              </button>
            )
          })}
          {g.group === 'Basics' && (
            <div className="toolbar-frames" ref={iconsRef}>
              <button
                className={`tool-btn ${activeKind === 'icon' || iconsOpen ? 'active' : ''}`}
                data-tip={iconsOpen ? undefined : 'Icons'}
                onClick={() => {
                  setIconsOpen((o) => !o)
                  setIconQuery('')
                }}
                aria-label="Icons"
              >
                <IconTriggerIcon size={17} />
              </button>
              {iconsOpen && (
                <div className="frames-popover panel icons-popover">
                  <input
                    className="icon-search"
                    type="search"
                    placeholder="Search icons…"
                    value={iconQuery}
                    onChange={(e) => setIconQuery(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === 'Escape') setIconsOpen(false)
                      if (e.key === 'Enter' && visibleIcons.length) armIcon(visibleIcons[0])
                    }}
                    autoFocus
                    spellCheck={false}
                    aria-label="Search icons"
                  />
                  <div className="icon-grid">
                    {visibleIcons.map((name) => {
                      const Icon = ICON_MAP[name]
                      return (
                        <button
                          key={name}
                          className={`icon-cell ${armedIconName === name ? 'active' : ''}`}
                          title={name}
                          aria-label={`${name} icon`}
                          onClick={() => armIcon(name)}
                        >
                          <Icon size={16} />
                        </button>
                      )
                    })}
                  </div>
                  {iconResults.length === 0 && (
                    <div className="icon-empty">No icons match "{iconQuery.trim()}"</div>
                  )}
                  {iconResults.length > visibleIcons.length && (
                    <div className="icon-count">
                      {visibleIcons.length} of {iconResults.length} — keep typing to narrow
                    </div>
                  )}
                </div>
              )}
            </div>
          )}
        </div>
      ))}
    </div>
  )
}
