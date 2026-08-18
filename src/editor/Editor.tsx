import { useCallback, useState } from 'react'
import { Maximize, Minus, Plus, Redo2, Undo2 } from 'lucide-react'
import { Canvas } from '../canvas/Canvas'
import { stageHandle } from '../canvas/stageHandle'
import { useStore, type PublishedScrawl } from '../store/useStore'
import { contentBounds } from '../model/document'
import type { Camera, ScrawlDocument } from '../model/types'
import { publishDocument, unpublishDocument, updatePublishedDocument } from '../api'
import { driveFileActive, isConnected } from '../drive'
import { TopBar } from './TopBar'
import { Toolbar } from './Toolbar'
import { SelectionMenu } from './SelectionMenu'
import './Editor.css'

function cameraForBounds(
  b: { x: number; y: number; w: number; h: number },
  vp: { w: number; h: number },
  pad = 48,
  maxZoom = 1,
): Camera {
  const zoom = Math.max(0.1, Math.min(maxZoom, (vp.w - pad * 2) / b.w, (vp.h - pad * 2) / b.h))
  return {
    zoom,
    x: (vp.w - b.w * zoom) / 2 - b.x * zoom,
    y: (vp.h - b.h * zoom) / 2 - b.y * zoom,
  }
}

export function Editor() {
  const [toast, setToast] = useState<{ msg: string; url?: string } | null>(null)

  // Stable identity: Editor re-renders on every pan/zoom frame (it watches the camera),
  // and the canvas keys its window listeners off this callback.
  const showToast = useCallback((msg: string) => setToast({ msg }), [])

  const camera = useStore((s) => s.camera)
  const canUndo = useStore((s) => s.past.length > 0)
  const canRedo = useStore((s) => s.future.length > 0)
  const {
    undo,
    redo,
    setCamera,
    setSelection,
    resetDocument,
    loadDocument,
    addRecent,
    removeRecent,
    setCurrentShare,
  } = useStore.getState()

  function fit() {
    const { doc, viewport } = useStore.getState()
    const b = contentBounds(doc)
    if (b) setCamera(cameraForBounds(b, viewport))
  }

  function zoomBy(factor: number) {
    const { camera: c, viewport } = useStore.getState()
    const newZoom = Math.min(4, Math.max(0.1, c.zoom * factor))
    // keep viewport center stable
    const cx = viewport.w / 2
    const cy = viewport.h / 2
    const worldX = (cx - c.x) / c.zoom
    const worldY = (cy - c.y) / c.zoom
    setCamera({ zoom: newZoom, x: cx - worldX * newZoom, y: cy - worldY * newZoom })
  }

  function exportJson() {
    const doc = useStore.getState().doc
    download(new Blob([JSON.stringify(doc, null, 2)], { type: 'application/json' }), `${doc.title}.json`)
  }

  function importJson(file: File) {
    const reader = new FileReader()
    reader.onload = () => {
      try {
        const doc = JSON.parse(String(reader.result)) as ScrawlDocument
        if (!doc.elements || !doc.artboards) throw new Error('Not a scrawl file')
        loadDocument(doc)
        setTimeout(fit, 30)
      } catch (e) {
        setToast({ msg: `Could not import: ${(e as Error).message}` })
      }
    }
    reader.readAsText(file)
  }

  function exportPng() {
    const stage = stageHandle.current
    const { doc, camera: prevCam, viewport, selectedIds } = useStore.getState()
    const b = contentBounds(doc)
    if (!stage || !b) return setToast({ msg: 'Nothing to export yet.' })

    // Fit content into view + drop selection so the whole drawing renders without the transformer.
    setSelection([])
    const cam = cameraForBounds(b, viewport, 24, 2)
    setCamera(cam)
    setTimeout(() => {
      const pad = 24
      const uri = stage.toDataURL({
        x: b.x * cam.zoom + cam.x - pad,
        y: b.y * cam.zoom + cam.y - pad,
        width: b.w * cam.zoom + pad * 2,
        height: b.h * cam.zoom + pad * 2,
        pixelRatio: 2,
      })
      downloadDataUrl(uri, `${doc.title}.png`)
      setCamera(prevCam)
      setSelection(selectedIds)
    }, 80)
  }

  async function publish() {
    const { doc, currentShare } = useStore.getState()
    if (!doc.elements.length && !doc.artboards.length) return setToast({ msg: 'Nothing to publish yet.' })
    const wasShared = !!currentShare
    setToast({ msg: wasShared ? 'Updating…' : 'Publishing…' })
    try {
      const { id, url } = wasShared
        ? await updatePublishedDocument(currentShare.id, doc)
        : await publishDocument(doc)
      // Bind the share to the Drive file the canvas is saved to, if any, so deleting
      // that file from Drive later auto-retires this share (see reconcileShares).
      const driveFileId = useStore.getState().driveFile?.id
      const ref = {
        id,
        url,
        title: doc.title || 'Untitled',
        publishedAt: new Date().toISOString(),
        ...(driveFileId ? { driveFileId } : {}),
      }
      setCurrentShare(ref)
      addRecent(ref)
      await navigator.clipboard.writeText(url).catch(() => {})
      setToast({
        msg: wasShared ? 'Link updated — copied to clipboard:' : 'Published — link copied to clipboard:',
        url,
      })
    } catch (e) {
      setToast({ msg: `${wasShared ? 'Update' : 'Publish'} failed: ${(e as Error).message}` })
    }
  }

  async function unpublish(r: PublishedScrawl) {
    const name = r.title || 'Untitled'
    if (!confirm(`Delete the share link for "${name}"? Anyone with the link will lose access.`)) {
      return
    }
    setToast({ msg: 'Deleting share link…' })
    try {
      await unpublishDocument(r.id)
      removeRecent(r.id)
      setToast({ msg: `Share link for "${name}" deleted.` })
    } catch (e) {
      setToast({ msg: `Could not delete share link: ${(e as Error).message}` })
    }
  }

  /**
   * Stop referencing Drive files the user has trashed or removed. Runs when Drive
   * (re)connects, so the only place you delete a shared scrawl is your own Drive —
   * its share link is retired here on the next visit, and the open document's Drive
   * association is dropped too if that file is no longer active. A file in the trash
   * counts as no-longer-active. Shares with no driveFileId (shared without Drive)
   * have nothing to reconcile against and are left for manual removal.
   */
  async function reconcileShares() {
    if (!isConnected()) return
    const { recents, driveFile: open } = useStore.getState()
    const bound = recents.filter((r) => r.driveFileId)

    // One existence check per distinct file id, run concurrently (the open file is
    // usually also a bound share). A file we can't reach — transient/auth error — is
    // left out of the map and treated as still active, so a network blip never
    // retires a share or drops an association.
    const ids = [...new Set([...bound.map((r) => r.driveFileId!), ...(open ? [open.id] : [])])]
    const active = new Map<string, boolean>()
    await Promise.all(
      ids.map((id) =>
        driveFileActive(id)
          .then((ok) => active.set(id, ok))
          .catch(() => {}),
      ),
    )
    const stale = (id: string) => active.get(id) === false

    // Retire share links whose backing Drive file is no longer active.
    let removed = 0
    for (const r of bound) {
      if (!stale(r.driveFileId!)) continue
      try {
        await unpublishDocument(r.id) // ignore if the server already lacks it
      } catch {
        /* fall through to drop it locally regardless */
      }
      removeRecent(r.id)
      removed++
    }
    if (removed) {
      setToast({
        msg: `Retired ${removed} share link${removed > 1 ? 's' : ''} — the Drive file was trashed or removed.`,
      })
    }

    // Drop the open canvas's Drive association if that file is no longer active,
    // so the app never offers to update (or otherwise points at) a trashed file.
    if (open && stale(open.id)) useStore.getState().setDriveFile(null)
  }

  function onNew() {
    if (confirm('Clear the canvas and start a new scrawl?')) resetDocument()
  }

  return (
    <div className="editor">
      <Canvas onToast={showToast} />

      <TopBar
        onNew={onNew}
        onImport={importJson}
        onExportJson={exportJson}
        onExportPng={exportPng}
        onPublish={publish}
        onUnpublish={unpublish}
        onToast={(msg) => setToast({ msg })}
        onAfterLoad={() => setTimeout(fit, 30)}
        onDriveConnected={reconcileShares}
      />

      <div className="history-controls panel">
        <button
          className="icon-btn tip-bottom"
          data-tip="Undo (⌘Z)"
          aria-label="Undo"
          onClick={undo}
          disabled={!canUndo}
        >
          <Undo2 size={16} />
        </button>
        <button
          className="icon-btn tip-bottom"
          data-tip="Redo (⌘⇧Z)"
          aria-label="Redo"
          onClick={redo}
          disabled={!canRedo}
        >
          <Redo2 size={16} />
        </button>
      </div>

      <Toolbar />
      <SelectionMenu />

      <div className="zoom-controls panel">
        <button
          className="icon-btn tip-top"
          data-tip="Zoom out"
          aria-label="Zoom out"
          onClick={() => zoomBy(1 / 1.2)}
        >
          <Minus size={15} />
        </button>
        <span className="zoom-pct">{Math.round(camera.zoom * 100)}%</span>
        <button
          className="icon-btn tip-top"
          data-tip="Zoom in"
          aria-label="Zoom in"
          onClick={() => zoomBy(1.2)}
        >
          <Plus size={15} />
        </button>
        <button
          className="icon-btn tip-top"
          data-tip="Fit to content"
          aria-label="Fit to content"
          onClick={fit}
        >
          <Maximize size={15} />
        </button>
      </div>

      {toast && (
        <div className="toast">
          <span>
            {toast.msg}{' '}
            {toast.url && (
              <a href={toast.url} target="_blank" rel="noreferrer">
                {toast.url}
              </a>
            )}
          </span>
          <button onClick={() => setToast(null)}>Dismiss</button>
        </div>
      )}
    </div>
  )
}

function download(blob: Blob, filename: string) {
  const url = URL.createObjectURL(blob)
  triggerDownload(url, filename)
  URL.revokeObjectURL(url)
}
function downloadDataUrl(uri: string, filename: string) {
  triggerDownload(uri, filename)
}
function triggerDownload(href: string, filename: string) {
  const a = document.createElement('a')
  a.href = href
  a.download = filename
  a.click()
}
