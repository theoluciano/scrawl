import { create } from 'zustand'
import { persist, type PersistStorage, type StorageValue } from 'zustand/middleware'
import { nanoid } from 'nanoid'
import type { Artboard, Camera, ScrawlDocument, ScrawlElement } from '../model/types'
import { newDocument } from '../model/document'
import type { ElementSpec, FrameSpec } from '../model/palette'
import type { DriveFileRef } from '../drive'
import { placedSize, type Bitmap } from '../canvas/bitmap'

const now = () => new Date().toISOString()
const HISTORY_LIMIT = 100

/**
 * Returns a mapper that rewrites cloned elements' groupIds to fresh ids (one new
 * id per source group), so a duplicated group becomes its own independent group
 * instead of rejoining the original. Ungrouped elements pass through untouched.
 */
function remapGroup() {
  const m = new Map<string, string>()
  return (el: ScrawlElement): ScrawlElement => {
    if (!el.groupId) return el
    let next = m.get(el.groupId)
    if (!next) {
      next = nanoid(8)
      m.set(el.groupId, next)
    }
    return { ...el, groupId: next }
  }
}

/**
 * State patch that appends one element as a single undoable step — the shape every
 * "place something" action shares. Overrides let a caller opt out of the defaults
 * (the pen leaves its stroke unselected; the tool palette drops text into editing).
 */
function addElement(
  s: StoreState,
  el: ScrawlElement,
  overrides?: Partial<Pick<StoreState, 'selectedIds' | 'editingId' | 'activeTool'>>,
) {
  return {
    past: [...s.past, s.doc].slice(-HISTORY_LIMIT),
    future: [],
    doc: { ...s.doc, updatedAt: now(), elements: [...s.doc.elements, el] },
    selectedIds: [el.id],
    duplicateOffset: null,
    editingId: null,
    ...overrides,
  }
}

export type NodePatch = Partial<
  Pick<
    ScrawlElement & Artboard,
    'x' | 'y' | 'w' | 'h' | 'label' | 'name' | 'showFrame' | 'fontSize' | 'color'
  >
>

export type ActiveTool =
  | { type: 'element'; spec: ElementSpec }
  | { type: 'artboard'; spec: FrameSpec }

/** A scrawl published to a share link, remembered locally so it stays findable. */
export interface PublishedScrawl {
  id: string
  title: string
  url: string
  publishedAt: string
  /**
   * The Google Drive file this share was published from, when known. Binds the
   * share's lifetime to that file: on app load (with Drive connected) the editor
   * reconciles, auto-deleting any share whose backing Drive file is gone. Shares
   * created without Drive have no id and are only ever removed manually.
   */
  driveFileId?: string
}

const RECENTS_LIMIT = 30

interface StoreState {
  doc: ScrawlDocument
  selectedIds: string[]
  editingId: string | null
  camera: Camera
  viewport: { w: number; h: number }
  activeTool: ActiveTool | null
  /**
   * True while ⌘/Ctrl is held with the pen armed: the canvas temporarily behaves
   * like the select tool, and the toolbar highlights Select instead of the pen.
   */
  toolSuspended: boolean
  /** True while a node is being dragged or resized (hides selection-anchored UI). */
  interacting: boolean
  /**
   * Spacing to apply on the next duplicate (Cmd+D). Armed by an option+drag so
   * repeated duplicates march with the same interval; null falls back to +24/+24.
   */
  duplicateOffset: { dx: number; dy: number } | null
  /** Locally-kept record of scrawls published to share links (newest first). */
  recents: PublishedScrawl[]
  /**
   * The share link the current canvas is published to, if any. Lets re-sharing
   * update the same link in place. Cleared when the canvas becomes a different
   * document (New / Import) or its link is deleted.
   */
  currentShare: PublishedScrawl | null
  /**
   * The Google Drive file the current canvas is saved to, if any. Lets re-saving
   * overwrite the same file in place. Cleared when the canvas becomes a different
   * document (New / Import). Independent of currentShare (KV share links).
   */
  driveFile: DriveFileRef | null
  /**
   * Whether the user has ever connected Google Drive. Persisted so the app can attempt
   * a silent, no-UI reconnect on load instead of making them click Connect every visit.
   * Cleared when they explicitly disconnect.
   */
  driveEverConnected: boolean
  /**
   * Folder path new scrawls are saved into ("/"-separated, e.g. "Wireframes/Scrawl").
   * Empty = My Drive root. The app find-or-creates these folders; with the drive.file
   * scope they're always folders the app itself created, not pre-existing Drive folders.
   */
  driveFolder: string
  past: ScrawlDocument[]
  future: ScrawlDocument[]

  setViewport: (w: number, h: number) => void
  setCamera: (c: Camera) => void
  setActiveTool: (tool: ActiveTool | null) => void
  setToolSuspended: (suspended: boolean) => void
  setInteracting: (interacting: boolean) => void

  pushHistory: () => void
  undo: () => void
  redo: () => void

  /** Place the armed tool at the given world-space bounds; clears the tool unless keepTool. */
  placeAt: (bounds: { x: number; y: number; w: number; h: number }, keepTool?: boolean) => void
  /**
   * Commit a freehand pen stroke as a 'drawing' element. `bounds` is the stroke's
   * world-space box and `points` its path normalized to that box. The stroke is not
   * selected and the pen stays armed, so consecutive strokes flow uninterrupted.
   */
  placeDrawing: (
    bounds: { x: number; y: number; w: number; h: number },
    points: number[],
  ) => void
  /**
   * Drop a pasted bitmap on the canvas as an 'image' element centered on `center`
   * (world space), sized by placedSize and left selected so it can be moved or
   * resized straight away.
   */
  placeImage: (bitmap: Bitmap, center: { x: number; y: number }) => void
  updateNodes: (patches: { id: string; patch: NodePatch }[]) => void
  deleteSelected: () => void
  duplicateSelected: () => void
  /** Clone selected nodes in place (no offset) and keep selection on the originals. */
  duplicateInPlace: () => void
  /** Arm (or clear) the spacing used by the next duplicate. */
  setDuplicateOffset: (offset: { dx: number; dy: number } | null) => void
  /** Nudge selected elements one step in z-order ('up' = toward front, 'down' = toward back). */
  reorderSelected: (direction: 'up' | 'down') => void
  /** Tag the selected elements (2+) as a single group, bringing them contiguous in z-order. */
  group: () => void
  /** Clear the group tag from every selected element (ungroups one or more groups). */
  ungroup: () => void
  /** Flip a toggle element's on/off state. */
  toggleSwitch: (id: string) => void

  setTitle: (title: string) => void
  setSelection: (ids: string[]) => void
  beginEditing: (id: string) => void
  setLabel: (id: string, label: string) => void
  endEditing: () => void

  loadDocument: (doc: ScrawlDocument) => void
  resetDocument: () => void

  /** Record a freshly-published scrawl (newest first, de-duped by id). */
  addRecent: (ref: PublishedScrawl) => void
  removeRecent: (id: string) => void
  clearRecents: () => void
  setCurrentShare: (ref: PublishedScrawl | null) => void
  /**
   * Bind an existing share (in recents / currentShare) to a Drive file id, so a
   * later "delete from Drive" reconciliation can retire it. Used when a canvas is
   * saved to Drive after it was already shared.
   */
  linkShareToDriveFile: (shareId: string, driveFileId: string) => void
  /** Associate (or clear) the Drive file the current canvas maps to. */
  setDriveFile: (ref: DriveFileRef | null) => void
  /** Remember (or forget) that Drive has been connected, gating silent reconnect on load. */
  setDriveEverConnected: (v: boolean) => void
  /** Set the folder path new scrawls are saved into. */
  setDriveFolder: (path: string) => void
}

/** The slice of the store written to localStorage (mirrors partialize below). */
type Persisted = Pick<
  StoreState,
  'doc' | 'recents' | 'currentShare' | 'driveFile' | 'driveEverConnected' | 'driveFolder'
>

/**
 * Longest autosave lags an edit: changes arriving inside the window collapse into one
 * write. persist writes on every store change, and a drag or resize changes the store
 * every frame — cheap when a document was a few KB of vectors, much less so now that a
 * pasted screenshot puts real bytes in it. The cost is losing at most this much work to
 * a crash; a close or tab switch flushes first.
 */
const AUTOSAVE_DEBOUNCE_MS = 400

let pending: { name: string; value: StorageValue<Persisted> } | null = null
let pendingTimer: ReturnType<typeof setTimeout> | null = null

function flushAutosave() {
  if (pendingTimer !== null) {
    clearTimeout(pendingTimer)
    pendingTimer = null
  }
  if (!pending) return
  const { name, value } = pending
  pending = null
  try {
    localStorage.setItem(name, JSON.stringify(value))
  } catch (e) {
    // Documents holding pasted screenshots can outgrow the browser's ~5MB quota. The
    // open canvas is unaffected and File ▸ Export / Save to Drive still take the whole
    // thing, so autosave just stops keeping up rather than the edit failing.
    console.warn('Scrawl: autosave skipped — browser storage is full.', e)
  }
}

// Losing the tab mid-debounce would drop the last edits, so write them out first.
window.addEventListener('pagehide', flushAutosave)
document.addEventListener('visibilitychange', () => {
  if (document.hidden) flushAutosave()
})

/** localStorage autosave: coalesced while edits are in flight, tolerant of a full quota. */
const autosaveStorage: PersistStorage<Persisted> = {
  getItem: (name) => {
    const str = localStorage.getItem(name)
    return str ? (JSON.parse(str) as StorageValue<Persisted>) : null
  },
  setItem: (name, value) => {
    pending = { name, value }
    if (pendingTimer === null) pendingTimer = setTimeout(flushAutosave, AUTOSAVE_DEBOUNCE_MS)
  },
  removeItem: (name) => {
    pending = null
    localStorage.removeItem(name)
  },
}

export const useStore = create<StoreState>()(
  persist(
    (set, get) => ({
      doc: newDocument(),
      selectedIds: [],
      editingId: null,
      camera: { x: 0, y: 0, zoom: 1 },
      viewport: { w: 0, h: 0 },
      activeTool: null,
      toolSuspended: false,
      interacting: false,
      duplicateOffset: null,
      recents: [],
      currentShare: null,
      driveFile: null,
      driveEverConnected: false,
      driveFolder: '',
      past: [],
      future: [],

      setViewport: (w, h) => set({ viewport: { w, h } }),
      setCamera: (camera) => set({ camera }),
      setActiveTool: (activeTool) => set({ activeTool, toolSuspended: false }),
      setToolSuspended: (toolSuspended) => {
        // Skip no-op writes: modifier keyups fire far more often than suspends.
        if (get().toolSuspended !== toolSuspended) set({ toolSuspended })
      },
      setInteracting: (interacting) => set({ interacting }),

      pushHistory: () =>
        set((s) => ({
          past: [...s.past, s.doc].slice(-HISTORY_LIMIT),
          future: [],
        })),

      undo: () =>
        set((s) => {
          if (!s.past.length) return s
          const prev = s.past[s.past.length - 1]
          return {
            doc: prev,
            past: s.past.slice(0, -1),
            future: [...s.future, s.doc],
            selectedIds: [],
            editingId: null,
          }
        }),

      redo: () =>
        set((s) => {
          if (!s.future.length) return s
          const next = s.future[s.future.length - 1]
          return {
            doc: next,
            future: s.future.slice(0, -1),
            past: [...s.past, s.doc],
            selectedIds: [],
            editingId: null,
          }
        }),

      placeAt: (b, keepTool = false) => {
        const tool = get().activeTool
        if (!tool) return
        const bounds = {
          x: Math.round(b.x),
          y: Math.round(b.y),
          w: Math.round(b.w),
          h: Math.round(b.h),
        }
        if (tool.type === 'element') {
          const el: ScrawlElement = {
            id: nanoid(8),
            kind: tool.spec.kind,
            ...bounds,
            label: tool.spec.defaultLabel ?? '',
            ...(tool.spec.icon ? { icon: tool.spec.icon } : {}),
          }
          set((s) =>
            addElement(s, el, {
              // Drop straight into label editing for text elements.
              editingId: tool.spec.kind === 'text' ? el.id : null,
              activeTool: keepTool ? s.activeTool : null,
            }),
          )
        } else {
          const count = get().doc.artboards.filter((a) => a.frame === tool.spec.frame).length
          const ab: Artboard = {
            id: nanoid(8),
            name: count ? `${tool.spec.label} ${count + 1}` : tool.spec.label,
            frame: tool.spec.frame,
            ...bounds,
          }
          set((s) => ({
            past: [...s.past, s.doc].slice(-HISTORY_LIMIT),
            future: [],
            doc: { ...s.doc, updatedAt: now(), artboards: [...s.doc.artboards, ab] },
            selectedIds: [ab.id],
            duplicateOffset: null,
            activeTool: keepTool ? s.activeTool : null,
          }))
        }
      },

      placeDrawing: (b, points) => {
        const tool = get().activeTool
        if (!tool || tool.type !== 'element') return
        const el: ScrawlElement = {
          id: nanoid(8),
          kind: 'drawing',
          x: Math.round(b.x),
          y: Math.round(b.y),
          w: Math.round(b.w),
          h: Math.round(b.h),
          label: '',
          points,
        }
        // Deliberately unselected: a bounding box after every stroke interrupts sketching.
        set((s) => addElement(s, el, { selectedIds: [] }))
      },

      placeImage: (bitmap, center) => {
        const { w, h } = placedSize(bitmap)
        const el: ScrawlElement = {
          id: nanoid(8),
          kind: 'image',
          x: Math.round(center.x - w / 2),
          y: Math.round(center.y - h / 2),
          w,
          h,
          label: '',
          src: bitmap.src,
        }
        set((s) => addElement(s, el))
      },

      updateNodes: (patches) =>
        set((s) => {
          const m = new Map(patches.map((p) => [p.id, p.patch]))
          return {
            doc: {
              ...s.doc,
              updatedAt: now(),
              elements: s.doc.elements.map((e) => (m.has(e.id) ? { ...e, ...m.get(e.id) } : e)),
              artboards: s.doc.artboards.map((a) => (m.has(a.id) ? { ...a, ...m.get(a.id) } : a)),
            },
          }
        }),

      deleteSelected: () =>
        set((s) => {
          if (!s.selectedIds.length) return s
          const sel = new Set(s.selectedIds)
          return {
            past: [...s.past, s.doc].slice(-HISTORY_LIMIT),
            future: [],
            doc: {
              ...s.doc,
              updatedAt: now(),
              elements: s.doc.elements.filter((e) => !sel.has(e.id)),
              artboards: s.doc.artboards.filter((a) => !sel.has(a.id)),
            },
            selectedIds: [],
            editingId: null,
          }
        }),

      duplicateSelected: () =>
        set((s) => {
          if (!s.selectedIds.length) return s
          const sel = new Set(s.selectedIds)
          const { dx, dy } = s.duplicateOffset ?? { dx: 24, dy: 24 }
          const newIds: string[] = []
          const clone = <T extends { id: string; x: number; y: number }>(n: T): T => {
            const id = nanoid(8)
            newIds.push(id)
            return { ...n, id, x: n.x + dx, y: n.y + dy }
          }
          const artboards = s.doc.artboards.filter((a) => sel.has(a.id)).map(clone)
          const elements = s.doc.elements.filter((e) => sel.has(e.id)).map(clone).map(remapGroup())
          return {
            past: [...s.past, s.doc].slice(-HISTORY_LIMIT),
            future: [],
            doc: {
              ...s.doc,
              updatedAt: now(),
              artboards: [...s.doc.artboards, ...artboards],
              elements: [...s.doc.elements, ...elements],
            },
            selectedIds: newIds,
          }
        }),

      duplicateInPlace: () =>
        set((s) => {
          if (!s.selectedIds.length) return s
          const sel = new Set(s.selectedIds)
          const clone = <T extends { id: string }>(n: T): T => ({ ...n, id: nanoid(8) })
          const artboards = s.doc.artboards.filter((a) => sel.has(a.id)).map(clone)
          const elements = s.doc.elements.filter((e) => sel.has(e.id)).map(clone).map(remapGroup())
          return {
            past: [...s.past, s.doc].slice(-HISTORY_LIMIT),
            future: [],
            doc: {
              ...s.doc,
              updatedAt: now(),
              artboards: [...s.doc.artboards, ...artboards],
              elements: [...s.doc.elements, ...elements],
            },
            // Selection stays on the originals so the active drag moves them,
            // leaving the fresh clones behind at the start position.
          }
        }),

      setDuplicateOffset: (duplicateOffset) => set({ duplicateOffset }),

      reorderSelected: (direction) =>
        set((s) => {
          // Only elements have a z-order; artboards always render behind them.
          const sel = new Set(s.selectedIds)
          if (!s.doc.elements.some((e) => sel.has(e.id))) return s
          const arr = [...s.doc.elements]
          if (direction === 'up') {
            // Walk from the top so contiguous selected runs move together.
            for (let i = arr.length - 2; i >= 0; i--) {
              if (sel.has(arr[i].id) && !sel.has(arr[i + 1].id)) {
                ;[arr[i], arr[i + 1]] = [arr[i + 1], arr[i]]
              }
            }
          } else {
            for (let i = 1; i < arr.length; i++) {
              if (sel.has(arr[i].id) && !sel.has(arr[i - 1].id)) {
                ;[arr[i], arr[i - 1]] = [arr[i - 1], arr[i]]
              }
            }
          }
          return {
            past: [...s.past, s.doc].slice(-HISTORY_LIMIT),
            future: [],
            doc: { ...s.doc, updatedAt: now(), elements: arr },
          }
        }),

      group: () =>
        set((s) => {
          const sel = new Set(s.selectedIds)
          const members = s.doc.elements.filter((e) => sel.has(e.id))
          if (members.length < 2) return s
          const gid = nanoid(8)
          const memberSet = new Set(members.map((m) => m.id))
          // Pull the members out, retag them, and reinsert them contiguously just after
          // the last non-member that preceded the topmost member, so the group reads as
          // one block sitting at the topmost member's z-position.
          const tagged = members.map((e) => ({ ...e, groupId: gid }))
          const rest = s.doc.elements.filter((e) => !memberSet.has(e.id))
          const lastMemberIdx = s.doc.elements.findLastIndex((e) => memberSet.has(e.id))
          const insertAt = s.doc.elements
            .slice(0, lastMemberIdx)
            .filter((e) => !memberSet.has(e.id)).length
          const elements = [...rest.slice(0, insertAt), ...tagged, ...rest.slice(insertAt)]
          return {
            past: [...s.past, s.doc].slice(-HISTORY_LIMIT),
            future: [],
            doc: { ...s.doc, updatedAt: now(), elements },
          }
        }),

      ungroup: () =>
        set((s) => {
          const sel = new Set(s.selectedIds)
          if (!s.doc.elements.some((e) => sel.has(e.id) && e.groupId)) return s
          return {
            past: [...s.past, s.doc].slice(-HISTORY_LIMIT),
            future: [],
            doc: {
              ...s.doc,
              updatedAt: now(),
              elements: s.doc.elements.map((e) => {
                if (!sel.has(e.id) || !e.groupId) return e
                const next = { ...e }
                delete next.groupId
                return next
              }),
            },
          }
        }),

      toggleSwitch: (id) =>
        set((s) => {
          const target = s.doc.elements.find((e) => e.id === id)
          if (!target || target.kind !== 'toggle') return s
          return {
            past: [...s.past, s.doc].slice(-HISTORY_LIMIT),
            future: [],
            doc: {
              ...s.doc,
              updatedAt: now(),
              elements: s.doc.elements.map((e) => (e.id === id ? { ...e, on: !e.on } : e)),
            },
          }
        }),

      setTitle: (title) => set((s) => ({ doc: { ...s.doc, title } })),

      // Selecting different nodes drops any armed duplicate spacing.
      setSelection: (ids) => set({ selectedIds: ids, duplicateOffset: null }),

      beginEditing: (id) =>
        set((s) => ({
          editingId: id,
          selectedIds: [id],
          past: [...s.past, s.doc].slice(-HISTORY_LIMIT),
          future: [],
        })),

      setLabel: (id, label) =>
        set((s) => ({
          doc: {
            ...s.doc,
            updatedAt: now(),
            elements: s.doc.elements.map((e) => (e.id === id ? { ...e, label } : e)),
            artboards: s.doc.artboards.map((a) => (a.id === id ? { ...a, name: label } : a)),
          },
        })),

      endEditing: () => set({ editingId: null }),

      loadDocument: (doc) =>
        set((s) => ({
          past: [...s.past, s.doc].slice(-HISTORY_LIMIT),
          future: [],
          doc,
          selectedIds: [],
          editingId: null,
          currentShare: null,
          driveFile: null,
        })),

      resetDocument: () =>
        set((s) => ({
          past: [...s.past, s.doc].slice(-HISTORY_LIMIT),
          future: [],
          doc: newDocument(),
          selectedIds: [],
          editingId: null,
          currentShare: null,
          driveFile: null,
        })),

      addRecent: (ref) =>
        set((s) => ({
          recents: [ref, ...s.recents.filter((r) => r.id !== ref.id)].slice(0, RECENTS_LIMIT),
        })),

      removeRecent: (id) =>
        set((s) => ({
          recents: s.recents.filter((r) => r.id !== id),
          currentShare: s.currentShare?.id === id ? null : s.currentShare,
        })),

      clearRecents: () => set({ recents: [] }),

      setCurrentShare: (ref) => set({ currentShare: ref }),

      linkShareToDriveFile: (shareId, driveFileId) =>
        set((s) => ({
          recents: s.recents.map((r) => (r.id === shareId ? { ...r, driveFileId } : r)),
          currentShare:
            s.currentShare?.id === shareId
              ? { ...s.currentShare, driveFileId }
              : s.currentShare,
        })),

      setDriveFile: (ref) => set({ driveFile: ref }),

      setDriveEverConnected: (v) => set({ driveEverConnected: v }),

      setDriveFolder: (path) => set({ driveFolder: path }),
    }),
    {
      name: 'scrawl-doc-v2',
      storage: autosaveStorage,
      partialize: (s) => ({
        doc: s.doc,
        recents: s.recents,
        currentShare: s.currentShare,
        driveFile: s.driveFile,
        driveEverConnected: s.driveEverConnected,
        driveFolder: s.driveFolder,
      }),
    },
  ),
)
