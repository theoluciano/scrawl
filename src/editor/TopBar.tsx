import { useEffect, useRef, useState } from 'react'
import {
  Copy,
  ExternalLink,
  FileDown,
  FilePlus,
  FileUp,
  History,
  ImageDown,
  Link2,
  Menu,
  Trash2,
} from 'lucide-react'
import { useStore, type PublishedScrawl } from '../store/useStore'
import { DriveMenu } from './DriveMenu'

interface TopBarProps {
  onNew: () => void
  onImport: (file: File) => void
  onExportJson: () => void
  onExportPng: () => void
  onPublish: () => void
  /** Delete the published doc from the server (and drop it from the list). */
  onUnpublish: (r: PublishedScrawl) => void
  /** Surface a status message in the toast (used by the Drive menu). */
  onToast: (msg: string) => void
  /** Fit the canvas to view after a document loads (used by the Drive menu). */
  onAfterLoad: () => void
  /** Called whenever Google Drive (re)connects, so shares can be reconciled. */
  onDriveConnected: () => void
}

/** Compact relative time like "just now", "5m ago", "3d ago". */
function timeAgo(iso: string): string {
  const diff = Date.now() - new Date(iso).getTime()
  if (!Number.isFinite(diff) || diff < 0) return ''
  const min = Math.floor(diff / 60000)
  if (min < 1) return 'just now'
  if (min < 60) return `${min}m ago`
  const hr = Math.floor(min / 60)
  if (hr < 24) return `${hr}h ago`
  const day = Math.floor(hr / 24)
  if (day < 30) return `${day}d ago`
  return new Date(iso).toLocaleDateString()
}

export function TopBar({
  onNew,
  onImport,
  onExportJson,
  onExportPng,
  onPublish,
  onUnpublish,
  onToast,
  onAfterLoad,
  onDriveConnected,
}: TopBarProps) {
  const fileInputRef = useRef<HTMLInputElement>(null)
  const recentsRef = useRef<HTMLDivElement>(null)
  const fileMenuRef = useRef<HTMLDivElement>(null)
  const [recentsOpen, setRecentsOpen] = useState(false)
  const [fileMenuOpen, setFileMenuOpen] = useState(false)
  const title = useStore((s) => s.doc.title)
  const recents = useStore((s) => s.recents)
  const isShared = useStore((s) => s.currentShare !== null)
  const { setTitle, clearRecents } = useStore.getState()

  useEffect(() => {
    if (!recentsOpen) return
    const onPointerDown = (e: PointerEvent) => {
      if (!recentsRef.current?.contains(e.target as Node)) setRecentsOpen(false)
    }
    window.addEventListener('pointerdown', onPointerDown)
    return () => window.removeEventListener('pointerdown', onPointerDown)
  }, [recentsOpen])

  useEffect(() => {
    if (!fileMenuOpen) return
    const onPointerDown = (e: PointerEvent) => {
      if (!fileMenuRef.current?.contains(e.target as Node)) setFileMenuOpen(false)
    }
    window.addEventListener('pointerdown', onPointerDown)
    return () => window.removeEventListener('pointerdown', onPointerDown)
  }, [fileMenuOpen])

  return (
    <div className="topbar panel">
      <span className="wordmark">Scrawl</span>

      <div className="topbar-divider" />

      <input
        className="title-input"
        value={title}
        onChange={(e) => setTitle(e.target.value)}
        aria-label="Document title"
        spellCheck={false}
      />

      <div className="topbar-divider" />

      <div className="topbar-filemenu" ref={fileMenuRef}>
        <button
          className={`icon-btn tip-bottom ${fileMenuOpen ? 'menu-active' : ''}`}
          data-tip={fileMenuOpen ? undefined : 'File'}
          aria-label="File menu"
          aria-haspopup="menu"
          aria-expanded={fileMenuOpen}
          onClick={() => setFileMenuOpen((o) => !o)}
        >
          <Menu size={16} />
        </button>
        {fileMenuOpen && (
          <div className="filemenu-popover panel" role="menu">
            <button
              className="filemenu-item"
              role="menuitem"
              onClick={() => {
                setFileMenuOpen(false)
                onNew()
              }}
            >
              <FilePlus size={15} />
              New scrawl
            </button>
            <button
              className="filemenu-item"
              role="menuitem"
              onClick={() => {
                setFileMenuOpen(false)
                fileInputRef.current?.click()
              }}
            >
              <FileUp size={15} />
              Import JSON
            </button>
            <button
              className="filemenu-item"
              role="menuitem"
              onClick={() => {
                setFileMenuOpen(false)
                onExportJson()
              }}
            >
              <FileDown size={15} />
              Export JSON
            </button>
            <button
              className="filemenu-item"
              role="menuitem"
              onClick={() => {
                setFileMenuOpen(false)
                onExportPng()
              }}
            >
              <ImageDown size={15} />
              Export PNG
            </button>
          </div>
        )}
      </div>

      <div className="topbar-recents" ref={recentsRef}>
        <button
          className={`icon-btn tip-bottom ${recentsOpen ? 'menu-active' : ''}`}
          data-tip={recentsOpen ? undefined : 'My shared scrawls'}
          aria-label="My shared scrawls"
          onClick={() => setRecentsOpen((o) => !o)}
        >
          <History size={16} />
        </button>
        {recentsOpen && (
          <div className="recents-popover panel">
            <div className="recents-header">
              <span className="popover-title">Shared scrawls</span>
              {recents.length > 0 && (
                <button
                  className="recents-clear"
                  title="Clears this list only — share links keep working"
                  onClick={clearRecents}
                >
                  Clear list
                </button>
              )}
            </div>
            {recents.length === 0 ? (
              <div className="recents-empty">
                Share a scrawl and its link will show up here.
              </div>
            ) : (
              <ul className="recents-list">
                {recents.map((r) => (
                  <li key={r.id} className="recents-item">
                    <a
                      className="recents-link"
                      href={r.url}
                      target="_blank"
                      rel="noreferrer"
                      title={r.url}
                    >
                      <span className="recents-title">{r.title || 'Untitled'}</span>
                      <span className="recents-date">{timeAgo(r.publishedAt)}</span>
                    </a>
                    <div className="recents-actions">
                      <button
                        className="icon-btn"
                        aria-label="Open in new tab"
                        title="Open in new tab"
                        onClick={() => window.open(r.url, '_blank', 'noopener')}
                      >
                        <ExternalLink size={14} />
                      </button>
                      <button
                        className="icon-btn"
                        aria-label="Copy link"
                        title="Copy link"
                        onClick={() => navigator.clipboard?.writeText(r.url).catch(() => {})}
                      >
                        <Copy size={14} />
                      </button>
                      <button
                        className="icon-btn danger"
                        aria-label="Delete share link"
                        title="Delete share link — anyone with the link loses access"
                        onClick={() => onUnpublish(r)}
                      >
                        <Trash2 size={14} />
                      </button>
                    </div>
                  </li>
                ))}
              </ul>
            )}
          </div>
        )}
      </div>

      <DriveMenu onToast={onToast} onAfterLoad={onAfterLoad} onConnected={onDriveConnected} />

      <button
        className="share-btn"
        onClick={onPublish}
        title={isShared ? 'Update the existing share link with the current canvas' : undefined}
      >
        <Link2 size={14} />
        {isShared ? 'Update' : 'Share'}
      </button>

      <input
        ref={fileInputRef}
        type="file"
        accept="application/json,.json"
        style={{ display: 'none' }}
        onChange={(e) => {
          const f = e.target.files?.[0]
          if (f) onImport(f)
          e.target.value = ''
        }}
      />
    </div>
  )
}
