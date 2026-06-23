import { useEffect, useRef, useState } from 'react'
import { Cloud, CloudUpload, FileText, LogOut, RefreshCw, Trash2 } from 'lucide-react'
import { useStore } from '../store/useStore'
import {
  connect,
  disconnect,
  driveConfigured,
  isConnected,
  listScrawls,
  loadFromDrive,
  reconnectSilently,
  removeFromDrive,
  saveToDrive,
  type DriveFileRef,
} from '../drive'

interface DriveMenuProps {
  /** Surface a status message in the editor's toast. */
  onToast: (msg: string) => void
  /** Called after a document is loaded from Drive, so the editor can fit it to view. */
  onAfterLoad: () => void
  /**
   * Called whenever Drive (re)connects — on explicit Connect and on the silent
   * reconnect at load. Lets the editor reconcile shares against live Drive files.
   */
  onConnected: () => void
}

/**
 * Optional Google Drive panel: connect, save the current canvas to the user's Drive,
 * and reopen previously saved scrawls. Renders nothing when no client id is configured.
 * Lives next to the KV "Share" flow without touching it.
 */
export function DriveMenu({ onToast, onAfterLoad, onConnected }: DriveMenuProps) {
  const ref = useRef<HTMLDivElement>(null)
  const [open, setOpen] = useState(false)
  const [connected, setConnected] = useState(isConnected())
  const [busy, setBusy] = useState(false)
  const [files, setFiles] = useState<DriveFileRef[] | null>(null)
  const driveFile = useStore((s) => s.driveFile)
  const driveFolder = useStore((s) => s.driveFolder)
  const { setDriveFile, setDriveEverConnected, setDriveFolder, loadDocument } = useStore.getState()

  // Hold the latest onConnected so the once-on-mount reconnect effect can call it
  // without taking it as a dep (it's a fresh closure each render, which would
  // otherwise re-fire the effect — and the silent reconnect — on every render).
  const onConnectedRef = useRef(onConnected)
  useEffect(() => {
    onConnectedRef.current = onConnected
  })

  useEffect(() => {
    if (!open) return
    const onPointerDown = (e: PointerEvent) => {
      if (!ref.current?.contains(e.target as Node)) setOpen(false)
    }
    window.addEventListener('pointerdown', onPointerDown)
    return () => window.removeEventListener('pointerdown', onPointerDown)
  }, [open])

  // On load, if the user has connected Drive before, try a no-UI reconnect so the
  // session feels continuous. Failure is silent — they just see "Connect" as usual.
  useEffect(() => {
    if (isConnected() || !useStore.getState().driveEverConnected) return
    let cancelled = false
    reconnectSilently().then((ok) => {
      if (ok && !cancelled) {
        setConnected(true)
        onConnectedRef.current()
      }
    })
    return () => {
      cancelled = true
    }
  }, [])

  if (!driveConfigured()) return null

  function toggleOpen() {
    const next = !open
    setOpen(next)
    // Lazily pull the file list the first time the popover opens while connected.
    if (next && connected && files === null) void refresh()
  }

  async function refresh() {
    setBusy(true)
    try {
      setFiles(await listScrawls())
    } catch (e) {
      onToast(`Drive: ${(e as Error).message}`)
    } finally {
      setBusy(false)
    }
  }

  async function handleConnect() {
    try {
      await connect()
      setConnected(true)
      setDriveEverConnected(true)
      onConnected()
      await refresh()
    } catch (e) {
      onToast(`Could not connect: ${(e as Error).message}`)
    }
  }

  function handleDisconnect() {
    disconnect()
    setConnected(false)
    setFiles(null)
    setDriveEverConnected(false) // respect intent: don't silently reconnect next load
    onToast('Disconnected from Google Drive.')
  }

  async function handleSave() {
    const { doc, driveFile: current } = useStore.getState()
    if (!doc.elements.length && !doc.artboards.length) {
      return onToast('Nothing to save yet.')
    }
    setBusy(true)
    onToast(current ? 'Updating in Drive…' : 'Saving to Drive…')
    try {
      const saved = await saveToDrive(doc, current?.id, useStore.getState().driveFolder)
      setDriveFile(saved)
      // If this canvas was already shared, bind that share to the file now, so
      // deleting it from Drive later auto-retires the link too.
      const share = useStore.getState().currentShare
      if (share) useStore.getState().linkShareToDriveFile(share.id, saved.id)
      setConnected(true)
      setDriveEverConnected(true)
      onToast(current ? `Updated “${saved.name}”.` : `Saved “${saved.name}” to Drive.`)
      await refresh()
    } catch (e) {
      onToast(`Drive save failed: ${(e as Error).message}`)
    } finally {
      setBusy(false)
    }
  }

  async function handleOpen(f: DriveFileRef) {
    setBusy(true)
    try {
      const doc = await loadFromDrive(f.id)
      if (!Array.isArray(doc.elements) || !Array.isArray(doc.artboards)) {
        throw new Error('Not a scrawl file')
      }
      loadDocument(doc) // clears driveFile…
      setDriveFile(f) // …then re-associate with the file we just opened
      setOpen(false)
      onAfterLoad()
      onToast(`Opened “${f.name}”.`)
    } catch (e) {
      onToast(`Could not open: ${(e as Error).message}`)
    } finally {
      setBusy(false)
    }
  }

  async function handleDelete(f: DriveFileRef) {
    if (!confirm(`Move “${f.name}” to your Google Drive trash?`)) return
    setBusy(true)
    try {
      await removeFromDrive(f.id)
      if (useStore.getState().driveFile?.id === f.id) setDriveFile(null)
      onToast(`Moved “${f.name}” to trash.`)
      await refresh()
    } catch (e) {
      onToast(`Could not delete: ${(e as Error).message}`)
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="topbar-drive" ref={ref}>
      <button
        className={`icon-btn tip-bottom ${open ? 'menu-active' : ''}`}
        data-tip={open ? undefined : 'Google Drive'}
        aria-label="Google Drive"
        aria-haspopup="menu"
        aria-expanded={open}
        onClick={toggleOpen}
      >
        <Cloud size={16} />
      </button>

      {open && (
        <div className="drive-popover panel">
          <div className="recents-header">
            <span className="popover-title">Google Drive</span>
            {connected && (
              <button className="recents-clear" onClick={handleDisconnect}>
                <LogOut size={12} /> Disconnect
              </button>
            )}
          </div>

          {!connected ? (
            <div className="drive-connect">
              <p className="recents-empty">
                Save scrawls to your own Google Drive and reopen them on any device.
              </p>
              <button className="google-btn" onClick={handleConnect}>
                <span className="google-btn-icon" aria-hidden="true">
                  <svg width="18" height="18" viewBox="0 0 18 18">
                    <path
                      fill="#4285F4"
                      d="M17.64 9.205c0-.639-.057-1.252-.164-1.841H9v3.481h4.844c-.209 1.125-.843 2.078-1.796 2.716v2.259h2.908c1.702-1.567 2.684-3.875 2.684-6.615z"
                    />
                    <path
                      fill="#34A853"
                      d="M9 18c2.43 0 4.467-.806 5.956-2.18l-2.908-2.259c-.806.54-1.837.859-3.048.859-2.344 0-4.328-1.583-5.036-3.711H.957v2.332C2.438 15.983 5.482 18 9 18z"
                    />
                    <path
                      fill="#FBBC05"
                      d="M3.964 10.71c-.18-.54-.282-1.117-.282-1.71s.102-1.17.282-1.71V4.958H.957C.348 6.173 0 7.548 0 9s.348 2.827.957 4.042l3.007-2.332z"
                    />
                    <path
                      fill="#EA4335"
                      d="M9 3.58c1.321 0 2.508.454 3.44 1.346l2.582-2.581C13.463.891 11.426 0 9 0 5.482 0 2.438 2.017.957 4.958L3.964 7.29C4.672 5.163 6.656 3.58 9 3.58z"
                    />
                  </svg>
                </span>
                <span className="google-btn-text">Continue with Google</span>
              </button>
            </div>
          ) : (
            <>
              <label className="drive-folder">
                <span className="drive-folder-label">Folder</span>
                <input
                  className="drive-folder-input"
                  value={driveFolder}
                  placeholder="My Drive (root)"
                  onChange={(e) => setDriveFolder(e.target.value)}
                  spellCheck={false}
                  aria-label="Drive folder path for new scrawls"
                  title="Where new scrawls are saved. Use / for subfolders, e.g. Wireframes/Scrawl. Blank = My Drive root."
                />
              </label>

              <div className="drive-actions">
                <button className="drive-save-btn" onClick={handleSave} disabled={busy}>
                  <CloudUpload size={14} />
                  {driveFile
                    ? `Update “${driveFile.name.replace(/\.scrawl\.json$/, '')}”`
                    : 'Save to Drive'}
                </button>
                <button
                  className="icon-btn"
                  aria-label="Refresh list"
                  title="Refresh list"
                  onClick={refresh}
                  disabled={busy}
                >
                  <RefreshCw size={14} />
                </button>
              </div>

              {files === null ? (
                <div className="recents-empty">{busy ? 'Loading…' : ''}</div>
              ) : files.length === 0 ? (
                <div className="recents-empty">No scrawls saved to Drive yet.</div>
              ) : (
                <ul className="recents-list">
                  {files.map((f) => (
                    <li
                      key={f.id}
                      className={`recents-item ${f.id === driveFile?.id ? 'drive-current' : ''}`}
                    >
                      <button className="recents-link drive-open" onClick={() => handleOpen(f)}>
                        <span className="recents-title">
                          <FileText size={12} /> {f.name.replace(/\.scrawl\.json$/, '')}
                        </span>
                        {f.modifiedTime && (
                          <span className="recents-date">
                            {new Date(f.modifiedTime).toLocaleString()}
                          </span>
                        )}
                      </button>
                      <div className="recents-actions">
                        <button
                          className="icon-btn danger"
                          aria-label="Delete from Drive"
                          title="Move to Drive trash"
                          onClick={() => handleDelete(f)}
                        >
                          <Trash2 size={14} />
                        </button>
                      </div>
                    </li>
                  ))}
                </ul>
              )}
            </>
          )}
        </div>
      )}
    </div>
  )
}
