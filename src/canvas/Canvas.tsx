import Konva from 'konva'
import { useEffect, useLayoutEffect, useMemo, useRef, useState, type CSSProperties } from 'react'
import { Group, Layer, Line, Rect, Stage, Transformer } from 'react-konva'
import { useStore, type ActiveTool } from '../store/useStore'
import type { Camera } from '../model/types'
import { ELEMENT_GROUPS, PEN_SPEC, SHAPE_SPECS } from '../model/palette'
import { ArtboardShapes, ElementShapes } from './shapes'
import { snapBounds } from './snapping'
import { SELECT, SNAP_THRESHOLD, TEXT } from './constants'
import { LabelEditor } from './LabelEditor'
import { stageHandle } from './stageHandle'
import { bitmapFromBlob, imageBlobFrom } from './bitmap'

/** Drags smaller than this (screen px) count as a click → place at default size. */
const CLICK_DRAG_THRESHOLD = 6

const TOOL_SHORTCUTS: Record<string, string> = { b: 'box', t: 'text', i: 'image', p: 'drawing' }

/** Padding (world px) added around a freehand stroke's box so it isn't visually clipped. */
const DRAW_PAD = 4

/** True when the given tool is the freehand pen. */
const isPenTool = (t: ActiveTool | null) => t?.type === 'element' && t.spec.kind === 'drawing'

/** True when the event is aimed at a text field, where the canvas shouldn't grab keys. */
function isTypingTarget(target: EventTarget | null): boolean {
  const tag = (target as HTMLElement | null)?.tagName
  return tag === 'INPUT' || tag === 'TEXTAREA'
}

/** Drop any selection left over from a modifier-suspend, skipping the no-op case. */
function clearPenSelection() {
  const s = useStore.getState()
  if (s.selectedIds.length) s.setSelection([])
}

/** Screen (stage) point → world point under the given camera. */
function toWorld(camera: Camera, p: { x: number; y: number }) {
  return { x: (p.x - camera.x) / camera.zoom, y: (p.y - camera.y) / camera.zoom }
}

/**
 * Where a pasted image should be centered (world space): the last pointer position over
 * the canvas if it's still on screen — the camera may have moved since — else the
 * viewport center.
 */
function pasteCenter(pointer: { x: number; y: number } | null): { x: number; y: number } {
  const { camera, viewport } = useStore.getState()
  if (pointer) {
    const sx = pointer.x * camera.zoom + camera.x
    const sy = pointer.y * camera.zoom + camera.y
    if (sx >= 0 && sy >= 0 && sx <= viewport.w && sy <= viewport.h) return pointer
  }
  return toWorld(camera, { x: viewport.w / 2, y: viewport.h / 2 })
}

/** Kinds whose label is rendered (and therefore editable via double-click). */
const LABELED_KINDS = new Set(['text', 'input', 'textarea', 'button', 'checkbox', 'radio', 'dropdown'])

/** onToast surfaces canvas-level failures (a clipboard image that won't decode). */
export function Canvas({ onToast }: { onToast?: (msg: string) => void }) {
  const containerRef = useRef<HTMLDivElement>(null)
  const stageRef = useRef<Konva.Stage>(null)
  const trRef = useRef<Konva.Transformer>(null)
  const nodeRefs = useRef(new Map<string, Konva.Group>())
  /**
   * Authoritative box for each node mid-resize. onTransform writes it synchronously
   * every frame so the Transformer (which re-measures right after) reads the current
   * size without waiting on a React render — keeps handles glued to the cursor.
   */
  const liveSize = useRef(new Map<string, { w: number; h: number }>())
  const dragStart = useRef<{
    positions: Map<string, { x: number; y: number }>
    /** True when the drag began with Option held — leaves a copy and arms the repeat spacing. */
    duplicate: boolean
  } | null>(null)

  const [size, setSize] = useState({ w: 0, h: 0 })
  const [guides, setGuides] = useState<{ v: number[]; h: number[] }>({ v: [], h: [] })
  const [placing, setPlacing] = useState<{ x0: number; y0: number; x1: number; y1: number } | null>(
    null,
  )
  // Rubber-band selection: click-drag on empty canvas. Coords are in world space.
  const [marquee, setMarquee] = useState<{ x0: number; y0: number; x1: number; y1: number } | null>(
    null,
  )
  // In-progress freehand pen stroke: a flat [x0,y0,x1,y1,…] list in world space.
  const [drawing, setDrawing] = useState<number[] | null>(null)
  /** Selection to fall back to when a marquee resolves (shift = add to existing). */
  const marqueeRef = useRef<{ additive: boolean; startSel: string[] } | null>(null)
  // Hold-Space pan mode: while true, click-drag moves the camera instead of
  // placing/drawing/marqueeing, and nodes stop listening so drags can't grab them.
  const [spacePan, setSpacePan] = useState(false)
  /** True while a space-pan drag is in flight (drives the grabbing cursor). */
  const [panning, setPanning] = useState(false)
  /** Screen-space anchor + camera at pan mousedown; releasePending defers the space
   *  keyup until mouseup so the gesture isn't cut off mid-drag. */
  const panRef = useRef<{
    px: number
    py: number
    camX: number
    camY: number
    releasePending: boolean
  } | null>(null)
  /** Last world-space pointer position seen over the stage; where a paste lands. */
  const pointerRef = useRef<{ x: number; y: number } | null>(null)

  const doc = useStore((s) => s.doc)
  const selectedIds = useStore((s) => s.selectedIds)
  const camera = useStore((s) => s.camera)
  const editingId = useStore((s) => s.editingId)
  const activeTool = useStore((s) => s.activeTool)
  const toolSuspended = useStore((s) => s.toolSuspended)
  const {
    setViewport,
    setCamera,
    setActiveTool,
    setToolSuspended,
    setInteracting,
    placeAt,
    placeDrawing,
    placeImage,
    pushHistory,
    updateNodes,
    setSelection,
    beginEditing,
    setLabel,
    endEditing,
    deleteSelected,
    duplicateSelected,
    duplicateInPlace,
    setDuplicateOffset,
    reorderSelected,
    group,
    ungroup,
    toggleSwitch,
    undo,
    redo,
  } = useStore.getState()

  const allBounds = useMemo(
    () => [
      ...doc.artboards.map((a) => ({ id: a.id, x: a.x, y: a.y, w: a.w, h: a.h })),
      ...doc.elements.map((e) => ({ id: e.id, x: e.x, y: e.y, w: e.w, h: e.h })),
    ],
    [doc],
  )
  const boundsById = useMemo(() => new Map(allBounds.map((b) => [b.id, b])), [allBounds])
  // Live handle to bounds for the getClientRect override below, which is patched onto
  // each node once and must read the current box without re-wrapping every render.
  const boundsRef = useRef(boundsById)
  useEffect(() => {
    boundsRef.current = boundsById
  }, [boundsById])
  const editingEl = editingId ? doc.elements.find((e) => e.id === editingId) ?? null : null

  // The tool the canvas should honor this render: null while ⌘/Ctrl suspends the pen.
  const armedTool = isPenTool(activeTool) && toolSuspended ? null : activeTool

  /** Ids of every element sharing the given element's group, or null if it's ungrouped. */
  function groupMatesOf(id: string): string[] | null {
    const el = doc.elements.find((e) => e.id === id)
    if (!el?.groupId) return null
    return doc.elements.filter((e) => e.groupId === el.groupId).map((e) => e.id)
  }

  // Keep Stage + store viewport in sync with the container size.
  useLayoutEffect(() => {
    const el = containerRef.current
    if (!el) return
    const update = () => {
      const w = el.clientWidth
      const h = el.clientHeight
      setSize({ w, h })
      setViewport(w, h)
    }
    update()
    const ro = new ResizeObserver(update)
    ro.observe(el)
    return () => ro.disconnect()
  }, [setViewport])

  // Expose the stage for PNG export.
  useEffect(() => {
    stageHandle.current = stageRef.current
    return () => {
      stageHandle.current = null
    }
  }, [])

  // Attach the transformer to the selected nodes.
  useEffect(() => {
    const tr = trRef.current
    if (!tr) return
    const nodes = selectedIds
      .map((id) => nodeRefs.current.get(id))
      .filter((n): n is Konva.Group => !!n)
    tr.nodes(nodes)
    tr.getLayer()?.batchDraw()
  }, [selectedIds, doc])

  // Keyboard shortcuts.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (isTypingTarget(e.target)) return
      const mod = e.metaKey || e.ctrlKey
      const key = e.key.toLowerCase()
      if (mod && key === 'z') {
        e.preventDefault()
        if (e.shiftKey) redo()
        else undo()
      } else if (mod && key === 'y') {
        e.preventDefault()
        redo()
      } else if (e.key === 'Delete' || e.key === 'Backspace') {
        e.preventDefault()
        deleteSelected()
      } else if ((e.key === ']' || e.key === '[') && useStore.getState().selectedIds.length) {
        e.preventDefault()
        reorderSelected(e.key === ']' ? 'up' : 'down')
      } else if (mod && key === 'd') {
        e.preventDefault()
        duplicateSelected()
      } else if (mod && key === 'g' && useStore.getState().selectedIds.length) {
        e.preventDefault()
        if (e.shiftKey) ungroup()
        else group()
      } else if (e.key === 'Escape') {
        if (useStore.getState().activeTool) {
          setActiveTool(null)
          setPlacing(null)
        } else {
          setSelection([])
          endEditing()
        }
      } else if (!mod && key === 'v') {
        setActiveTool(null)
        setPlacing(null)
      } else if (!mod && TOOL_SHORTCUTS[key]) {
        const spec = [PEN_SPEC, ...SHAPE_SPECS, ...ELEMENT_GROUPS.flatMap((g) => g.items)].find(
          (i) => i.kind === TOOL_SHORTCUTS[key],
        )
        if (spec) setActiveTool({ type: 'element', spec })
      }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [undo, redo, deleteSelected, duplicateSelected, reorderSelected, group, ungroup, setSelection, endEditing, setActiveTool])

  // Hold ⌘ or Ctrl (the app treats them interchangeably) while the pen is armed to
  // temporarily get the select tool; releasing the key returns to the pen and drops
  // any selection so sketching resumes without a bounding box on screen.
  useEffect(() => {
    const isMod = (e: KeyboardEvent) => e.key === 'Meta' || e.key === 'Control'
    const onDown = (e: KeyboardEvent) => {
      if (!e.repeat && isMod(e) && isPenTool(useStore.getState().activeTool)) {
        setToolSuspended(true)
      }
    }
    const onUp = (e: KeyboardEvent) => {
      if (!isMod(e)) return
      // Mid-gesture the release waits for the gesture's end (maybeReleasePen) —
      // un-suspending here would flip draggable off and make Konva abort the drag.
      if (dragStart.current || marqueeRef.current) return
      setToolSuspended(false)
      if (isPenTool(useStore.getState().activeTool)) clearPenSelection()
    }
    // Keyup never fires if focus leaves the window while the key is down.
    const onBlur = () => {
      setToolSuspended(false)
      if (isPenTool(useStore.getState().activeTool)) clearPenSelection()
    }
    window.addEventListener('keydown', onDown)
    window.addEventListener('keyup', onUp)
    window.addEventListener('blur', onBlur)
    return () => {
      window.removeEventListener('keydown', onDown)
      window.removeEventListener('keyup', onUp)
      window.removeEventListener('blur', onBlur)
    }
  }, [setToolSuspended])

  // Hold Space to temporarily pan; takes precedence over the armed tool and the
  // ⌘/Ctrl select-suspend while held.
  useEffect(() => {
    const onDown = (e: KeyboardEvent) => {
      if (e.code !== 'Space' || e.repeat) return
      if (isTypingTarget(e.target)) return
      // Space would otherwise scroll the page or re-fire a just-clicked toolbar button.
      e.preventDefault()
      const target = e.target as HTMLElement | null
      if (target?.tagName === 'BUTTON') target.blur()
      // Mid element-drag: flipping draggable off would make Konva abort the drag.
      if (dragStart.current) return
      setSpacePan(true)
    }
    const onUp = (e: KeyboardEvent) => {
      if (e.code !== 'Space') return
      // Mid-pan the release waits for mouseup (onStageMouseUp) so the drag finishes.
      if (panRef.current) {
        panRef.current.releasePending = true
        return
      }
      setSpacePan(false)
    }
    // Keyup never fires if focus leaves the window while the key is down.
    const onBlur = () => {
      panRef.current = null
      setPanning(false)
      setSpacePan(false)
    }
    window.addEventListener('keydown', onDown)
    window.addEventListener('keyup', onUp)
    window.addEventListener('blur', onBlur)
    return () => {
      window.removeEventListener('keydown', onDown)
      window.removeEventListener('keyup', onUp)
      window.removeEventListener('blur', onBlur)
    }
  }, [])

  // Paste a screenshot (or any clipboard image) onto the canvas as an image element.
  // Non-image pastes are left alone so the browser's own handling still applies.
  useEffect(() => {
    const onPaste = (e: ClipboardEvent) => {
      if (isTypingTarget(e.target)) return
      const blob = imageBlobFrom(e.clipboardData)
      if (!blob) return
      e.preventDefault()
      // Decoding + re-encoding is async, so capture the drop point now: by the time
      // the bitmap is ready the pointer may have moved somewhere else entirely.
      const center = pasteCenter(pointerRef.current)
      bitmapFromBlob(blob).then(
        (bitmap) => placeImage(bitmap, center),
        (err: Error) => onToast?.(`Could not paste that image — ${err.message}.`),
      )
    }
    window.addEventListener('paste', onPaste)
    return () => window.removeEventListener('paste', onPaste)
  }, [placeImage, onToast])

  function onWheel(e: Konva.KonvaEventObject<WheelEvent>) {
    e.evt.preventDefault()
    const stage = stageRef.current
    if (!stage) return
    const pointer = stage.getPointerPosition()
    if (!pointer) return

    if (e.evt.ctrlKey || e.evt.metaKey) {
      const scaleBy = 1.05
      const oldScale = camera.zoom
      const newScale = Math.min(
        4,
        Math.max(0.1, e.evt.deltaY > 0 ? oldScale / scaleBy : oldScale * scaleBy),
      )
      const worldX = (pointer.x - camera.x) / oldScale
      const worldY = (pointer.y - camera.y) / oldScale
      setCamera({
        x: pointer.x - worldX * newScale,
        y: pointer.y - worldY * newScale,
        zoom: newScale,
      })
    } else {
      setCamera({ x: camera.x - e.evt.deltaX, y: camera.y - e.evt.deltaY, zoom: camera.zoom })
    }
  }

  /** Finish a modifier release that arrived mid-gesture: back to the pen, selection dropped. */
  function maybeReleasePen(evt: MouseEvent) {
    if (toolSuspended && !evt.metaKey && !evt.ctrlKey) {
      setToolSuspended(false)
      clearPenSelection()
    }
  }

  function onStageMouseDown(e: Konva.KonvaEventObject<MouseEvent>) {
    if (spacePan) {
      const pointer = stageRef.current?.getPointerPosition()
      if (!pointer) return
      panRef.current = {
        px: pointer.x,
        py: pointer.y,
        camX: camera.x,
        camY: camera.y,
        releasePending: false,
      }
      setPanning(true)
      return
    }
    if (armedTool) {
      const pointer = stageRef.current?.getPointerPosition()
      if (!pointer) return
      const w = toWorld(camera, pointer)
      // The pen draws a freehand path instead of dragging out a placement box.
      if (isPenTool(armedTool)) {
        setDrawing([w.x, w.y])
        return
      }
      setPlacing({ x0: w.x, y0: w.y, x1: w.x, y1: w.y })
      return
    }
    // Empty-canvas press starts a rubber-band selection. (Panning is two-finger /
    // scroll via onWheel, so the click-drag gesture is free for marquee.)
    if (e.target === e.target.getStage()) {
      if (editingId) endEditing()
      const pointer = stageRef.current?.getPointerPosition()
      if (!pointer) return
      const w = toWorld(camera, pointer)
      marqueeRef.current = {
        additive: e.evt.shiftKey,
        startSel: e.evt.shiftKey ? [...useStore.getState().selectedIds] : [],
      }
      setMarquee({ x0: w.x, y0: w.y, x1: w.x, y1: w.y })
    }
  }

  function onStageMouseMove() {
    const pointer = stageRef.current?.getPointerPosition()
    if (!pointer) return
    const pan = panRef.current
    if (pan) {
      setCamera({
        x: pan.camX + (pointer.x - pan.px),
        y: pan.camY + (pointer.y - pan.py),
        zoom: camera.zoom,
      })
      return
    }
    const w = toWorld(camera, pointer)
    pointerRef.current = w
    if (drawing) setDrawing([...drawing, w.x, w.y])
    else if (placing) setPlacing({ ...placing, x1: w.x, y1: w.y })
    else if (marquee) setMarquee({ ...marquee, x1: w.x, y1: w.y })
  }

  function onStageMouseUp(e: Konva.KonvaEventObject<MouseEvent>) {
    const pan = panRef.current
    if (pan) {
      panRef.current = null
      setPanning(false)
      if (pan.releasePending) setSpacePan(false)
      return
    }
    if (drawing) {
      const pts = drawing
      setDrawing(null)
      // Need at least two points, and a stroke with some extent — a plain click draws nothing.
      if (pts.length >= 4) {
        const xs = pts.filter((_, i) => i % 2 === 0)
        const ys = pts.filter((_, i) => i % 2 === 1)
        const minX = Math.min(...xs)
        const minY = Math.min(...ys)
        const extentX = Math.max(...xs) - minX
        const extentY = Math.max(...ys) - minY
        if (extentX >= 2 || extentY >= 2) {
          const x = minX - DRAW_PAD
          const y = minY - DRAW_PAD
          const w = extentX + DRAW_PAD * 2
          const h = extentY + DRAW_PAD * 2
          // Normalize to the padded box and trim precision to keep the document small.
          const norm = pts.map((v, i) =>
            Math.round((((i % 2 === 0 ? v - x : v - y) / (i % 2 === 0 ? w : h))) * 1000) / 1000,
          )
          placeDrawing({ x, y, w, h }, norm)
        }
      }
      return
    }

    if (placing && activeTool) {
      const dx = Math.abs(placing.x1 - placing.x0) * camera.zoom
      const dy = Math.abs(placing.y1 - placing.y0) * camera.zoom
      const spec = activeTool.spec
      const bounds =
        dx < CLICK_DRAG_THRESHOLD && dy < CLICK_DRAG_THRESHOLD
          ? // Click → drop at the spec's default size, centered on the click.
            { x: placing.x0 - spec.w / 2, y: placing.y0 - spec.h / 2, w: spec.w, h: spec.h }
          : {
              x: Math.min(placing.x0, placing.x1),
              y: Math.min(placing.y0, placing.y1),
              w: Math.max(16, Math.abs(placing.x1 - placing.x0)),
              h: Math.max(16, Math.abs(placing.y1 - placing.y0)),
            }
      // Hold shift (or alt) to keep the tool armed for repeat placement.
      placeAt(bounds, e.evt.shiftKey || e.evt.altKey)
      setPlacing(null)
      return
    }

    if (marquee) {
      const m = marquee
      const ref = marqueeRef.current
      marqueeRef.current = null
      setMarquee(null)
      const additive = ref?.additive ?? false
      const base = additive ? ref?.startSel ?? [] : []
      const movedPx = Math.max(Math.abs(m.x1 - m.x0), Math.abs(m.y1 - m.y0)) * camera.zoom
      if (movedPx < CLICK_DRAG_THRESHOLD) {
        // A plain click on empty canvas clears selection (shift keeps it).
        setSelection(base)
        maybeReleasePen(e.evt)
        return
      }
      const rx1 = Math.min(m.x0, m.x1)
      const ry1 = Math.min(m.y0, m.y1)
      const rx2 = Math.max(m.x0, m.x1)
      const ry2 = Math.max(m.y0, m.y1)
      type B = { x: number; y: number; w: number; h: number }
      const intersects = (b: B) =>
        !(b.x > rx2 || b.x + b.w < rx1 || b.y > ry2 || b.y + b.h < ry1)
      const contains = (b: B) =>
        b.x >= rx1 && b.y >= ry1 && b.x + b.w <= rx2 && b.y + b.h <= ry2
      // Elements select on touch; artboards only when fully enclosed, so marqueeing
      // controls that sit on a frame grabs the controls, not the frame.
      // Touching any group member grabs the whole group.
      const touchedGroups = new Set(
        doc.elements.filter((el) => el.groupId && intersects(el)).map((el) => el.groupId),
      )
      const hits = [
        ...doc.elements
          .filter((el) => intersects(el) || (el.groupId && touchedGroups.has(el.groupId)))
          .map((el) => el.id),
        ...doc.artboards.filter(contains).map((a) => a.id),
      ]
      setSelection(additive ? [...new Set([...base, ...hits])] : hits)
      maybeReleasePen(e.evt)
    }
  }

  const ghost = placing && {
    x: Math.min(placing.x0, placing.x1),
    y: Math.min(placing.y0, placing.y1),
    w: Math.abs(placing.x1 - placing.x0),
    h: Math.abs(placing.y1 - placing.y0),
  }

  function onNodeClick(e: Konva.KonvaEventObject<MouseEvent>, id: string) {
    e.cancelBubble = true
    const cur = useStore.getState().selectedIds
    const mates = groupMatesOf(id)
    if (e.evt.shiftKey) {
      if (mates) {
        // Toggle the whole group in/out of the selection.
        const allIn = mates.every((m) => cur.includes(m))
        setSelection(
          allIn ? cur.filter((c) => !mates.includes(c)) : [...new Set([...cur, ...mates])],
        )
      } else {
        setSelection(cur.includes(id) ? cur.filter((s) => s !== id) : [...cur, id])
      }
      return
    }
    if (mates) {
      // Leave selection alone if the group is already exactly selected, or this member
      // is already drilled into — so a following double-click can drill in / edit.
      const drilledIn = cur.length === 1 && cur[0] === id
      const mateSet = new Set(mates)
      const groupExactlySelected = cur.length === mates.length && cur.every((c) => mateSet.has(c))
      if (!drilledIn && !groupExactlySelected) setSelection(mates)
      return
    }
    if (!cur.includes(id)) setSelection([id])
  }

  function onNodeDragStart(_e: Konva.KonvaEventObject<DragEvent>, id: string) {
    let sel = useStore.getState().selectedIds
    if (!sel.includes(id)) {
      // Grabbing an unselected element selects it; if it's grouped, grab the whole group.
      const next = groupMatesOf(id) ?? [id]
      setSelection(next)
      sel = next
    }
    const duplicate = _e.evt.altKey
    if (duplicate) {
      // Option+drag: leave a copy behind at the current position and drag the
      // originals out. duplicateInPlace keeps the selection on the originals and
      // pushes its own history entry, so we skip the manual pushHistory below.
      duplicateInPlace()
    } else {
      pushHistory()
    }
    setInteracting(true)
    const positions = new Map<string, { x: number; y: number }>()
    for (const sid of sel) {
      const b = boundsById.get(sid)
      if (b) positions.set(sid, { x: b.x, y: b.y })
    }
    if (!positions.has(id)) {
      const b = boundsById.get(id)
      if (b) positions.set(id, { x: b.x, y: b.y })
    }
    dragStart.current = { positions, duplicate }
  }

  function onNodeDragMove(e: Konva.KonvaEventObject<DragEvent>, id: string) {
    const ds = dragStart.current
    if (!ds) return
    const node = e.target as Konva.Group
    const b = boundsById.get(id)
    if (!b) return

    const others = allBounds.filter((o) => !ds.positions.has(o.id))
    const snap = snapBounds(
      { x: node.x(), y: node.y(), w: b.w, h: b.h },
      others,
      SNAP_THRESHOLD / camera.zoom,
    )
    node.position({ x: snap.x, y: snap.y })

    const start = ds.positions.get(id)!
    const dx = snap.x - start.x
    const dy = snap.y - start.y
    for (const [sid, sp] of ds.positions) {
      if (sid === id) continue
      nodeRefs.current.get(sid)?.position({ x: sp.x + dx, y: sp.y + dy })
    }
    setGuides({ v: snap.vline != null ? [snap.vline] : [], h: snap.hline != null ? [snap.hline] : [] })
  }

  function onNodeDragEnd(_e: Konva.KonvaEventObject<DragEvent>, id: string) {
    const ds = dragStart.current
    setGuides({ v: [], h: [] })
    setInteracting(false)
    if (!ds) return
    const node = nodeRefs.current.get(id)
    const start = ds.positions.get(id)!
    const dx = node ? node.x() - start.x : 0
    const dy = node ? node.y() - start.y : 0
    const patches = [...ds.positions].map(([sid, sp]) => ({
      id: sid,
      patch: { x: Math.round(sp.x + dx), y: Math.round(sp.y + dy) },
    }))
    updateNodes(patches)
    // Remember the spacing from an option+drag so Cmd+D repeats the same interval.
    if (ds.duplicate) {
      const rdx = Math.round(dx)
      const rdy = Math.round(dy)
      setDuplicateOffset(rdx || rdy ? { dx: rdx, dy: rdy } : null)
    }
    dragStart.current = null
    maybeReleasePen(_e.evt)
  }

  // Snapshot the starting box of every node so the first resize frame has a base to
  // scale from (and liveSize is populated before the Transformer re-measures).
  function onTransformStart() {
    pushHistory()
    setInteracting(true)
    liveSize.current.clear()
    for (const sid of useStore.getState().selectedIds) {
      const b = boundsById.get(sid)
      if (b) liveSize.current.set(sid, { w: b.w, h: b.h })
    }
  }

  // Resize like a drag: bake Konva's live Group scale into real w/h every frame and
  // reset the scale to 1. Children then redraw from w/h via their own layout rules
  // (only the container grows; labels, checkboxes, chevrons keep their intrinsic size)
  // instead of stretching uniformly until drop.
  function onTransform() {
    const patches = []
    for (const sid of useStore.getState().selectedIds) {
      const node = nodeRefs.current.get(sid)
      const cur = liveSize.current.get(sid)
      if (!node || !cur) continue
      const w = Math.max(16, Math.round(cur.w * node.scaleX()))
      const h = Math.max(16, Math.round(cur.h * node.scaleY()))
      node.scale({ x: 1, y: 1 })
      liveSize.current.set(sid, { w, h })
      patches.push({ id: sid, patch: { x: Math.round(node.x()), y: Math.round(node.y()), w, h } })
    }
    if (patches.length) updateNodes(patches)
  }

  function onTransformEnd() {
    setInteracting(false)
    liveSize.current.clear()
  }

  const setRef = (id: string) => (node: Konva.Group | null) => {
    if (!node) {
      nodeRefs.current.delete(id)
      return
    }
    nodeRefs.current.set(id, node)
    // The resize Transformer positions its handles from node.getClientRect(), which for
    // a Group is the union of its children — so per-kind layout (text inset, a tiny
    // checkbox box, a chevron) makes that union drift from the actual element box and
    // the handles land in the wrong place. Anchor the Transformer to the element's own
    // local box instead: liveSize mid-resize (updated synchronously each frame), else
    // the committed design box.
    const patched = node as Konva.Group & { __boxRect?: boolean }
    if (!patched.__boxRect) {
      patched.__boxRect = true
      const original = node.getClientRect.bind(node)
      node.getClientRect = ((config?: Parameters<Konva.Group['getClientRect']>[0]) => {
        if (config?.skipTransform) {
          const box = liveSize.current.get(id) ?? boundsRef.current.get(id)
          if (box) return { x: 0, y: 0, width: box.w, height: box.h }
        }
        return original(config)
      }) as Konva.Group['getClientRect']
    }
  }

  const longLine = 100000

  // Dotted background that pans/zooms with the camera (CSS, so it costs nothing to render).
  const dotSpacing = 24 * camera.zoom
  const bgStyle: CSSProperties = {
    position: 'absolute',
    inset: 0,
    background: '#fafafa',
    cursor: spacePan ? (panning ? 'grabbing' : 'grab') : armedTool ? 'crosshair' : undefined,
    ...(dotSpacing > 9
      ? {
          backgroundImage: 'radial-gradient(circle, #d7d7dc 1px, transparent 1.1px)',
          backgroundSize: `${dotSpacing}px ${dotSpacing}px`,
          backgroundPosition: `${camera.x}px ${camera.y}px`,
        }
      : {}),
  }

  return (
    <div ref={containerRef} style={bgStyle}>
      <Stage
        ref={stageRef}
        width={size.w}
        height={size.h}
        x={camera.x}
        y={camera.y}
        scaleX={camera.zoom}
        scaleY={camera.zoom}
        onWheel={onWheel}
        onMouseDown={onStageMouseDown}
        onMouseMove={onStageMouseMove}
        onMouseUp={onStageMouseUp}
      >
        <Layer>
          {doc.artboards.map((ab) => (
            <Group
              key={ab.id}
              ref={setRef(ab.id)}
              x={ab.x}
              y={ab.y}
              draggable={!armedTool && !spacePan}
              listening={!armedTool && !spacePan}
              onClick={(e) => onNodeClick(e, ab.id)}
              onDragStart={(e) => onNodeDragStart(e, ab.id)}
              onDragMove={(e) => onNodeDragMove(e, ab.id)}
              onDragEnd={(e) => onNodeDragEnd(e, ab.id)}
            >
              <ArtboardShapes ab={ab} />
            </Group>
          ))}

          {doc.elements.map((el) => (
            <Group
              key={el.id}
              ref={setRef(el.id)}
              x={el.x}
              y={el.y}
              draggable={!armedTool && !spacePan}
              listening={!armedTool && !spacePan}
              onClick={(e) => onNodeClick(e, el.id)}
              onDblClick={() => {
                // First double-click on a group drills into the member; only once it's
                // the sole selection does double-click fall through to its own action.
                const cur = useStore.getState().selectedIds
                if (el.groupId && !(cur.length === 1 && cur[0] === el.id)) {
                  setSelection([el.id])
                  return
                }
                if (el.kind === 'toggle') toggleSwitch(el.id)
                else if (LABELED_KINDS.has(el.kind)) beginEditing(el.id)
              }}
              onDragStart={(e) => onNodeDragStart(e, el.id)}
              onDragMove={(e) => onNodeDragMove(e, el.id)}
              onDragEnd={(e) => onNodeDragEnd(e, el.id)}
            >
              <ElementShapes el={el} hideLabel={el.id === editingId} />
            </Group>
          ))}

          {guides.v.map((x, i) => (
            <Line key={`v${i}`} points={[x, -longLine, x, longLine]} stroke={SELECT} strokeWidth={1 / camera.zoom} listening={false} />
          ))}
          {guides.h.map((y, i) => (
            <Line key={`h${i}`} points={[-longLine, y, longLine, y]} stroke={SELECT} strokeWidth={1 / camera.zoom} listening={false} />
          ))}

          {ghost && ghost.w * camera.zoom >= CLICK_DRAG_THRESHOLD && (
            <Rect
              x={ghost.x}
              y={ghost.y}
              width={ghost.w}
              height={ghost.h}
              stroke={SELECT}
              strokeWidth={1.5 / camera.zoom}
              dash={[6 / camera.zoom, 4 / camera.zoom]}
              fill="rgba(99, 102, 241, 0.06)"
              listening={false}
            />
          )}

          {drawing && drawing.length >= 4 && (
            <Line
              points={drawing}
              stroke={TEXT}
              strokeWidth={2}
              lineCap="round"
              lineJoin="round"
              tension={0.25}
              listening={false}
            />
          )}

          {marquee && (
            <Rect
              x={Math.min(marquee.x0, marquee.x1)}
              y={Math.min(marquee.y0, marquee.y1)}
              width={Math.abs(marquee.x1 - marquee.x0)}
              height={Math.abs(marquee.y1 - marquee.y0)}
              stroke={SELECT}
              strokeWidth={1 / camera.zoom}
              fill="rgba(99, 102, 241, 0.08)"
              listening={false}
            />
          )}

          <Transformer
            ref={trRef}
            listening={!spacePan}
            rotateEnabled={false}
            flipEnabled={false}
            keepRatio={false}
            ignoreStroke
            anchorSize={8}
            borderStroke={SELECT}
            anchorStroke={SELECT}
            onTransformStart={onTransformStart}
            onTransform={onTransform}
            onTransformEnd={onTransformEnd}
            boundBoxFunc={(oldBox, newBox) =>
              newBox.width < 16 || newBox.height < 16 ? oldBox : newBox
            }
          />
        </Layer>
      </Stage>

      {editingEl && (
        <LabelEditor
          el={editingEl}
          camera={camera}
          onChange={(v) => setLabel(editingEl.id, v)}
          onDone={endEditing}
        />
      )}
    </div>
  )
}
