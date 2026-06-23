import Konva from 'konva'
import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { useParams } from 'react-router-dom'
import { Layer, Stage } from 'react-konva'
import { StaticArtboard, StaticElement } from '../canvas/shapes'
import { fetchPublishedDocument } from '../api'
import { contentBounds } from '../model/document'
import type { Camera, ScrawlDocument } from '../model/types'

export function Viewer() {
  const { id } = useParams<{ id: string }>()
  const containerRef = useRef<HTMLDivElement>(null)
  const stageRef = useRef<Konva.Stage>(null)
  const [doc, setDoc] = useState<ScrawlDocument | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [size, setSize] = useState({ w: 0, h: 0 })
  const [camera, setCamera] = useState<Camera>({ x: 0, y: 0, zoom: 1 })

  useEffect(() => {
    if (!id) return
    fetchPublishedDocument(id)
      .then(setDoc)
      .catch((e) => setError(e.message))
  }, [id])

  useLayoutEffect(() => {
    const el = containerRef.current
    if (!el) return
    const update = () => setSize({ w: el.clientWidth, h: el.clientHeight })
    update()
    const ro = new ResizeObserver(update)
    ro.observe(el)
    return () => ro.disconnect()
  }, [doc])

  // Fit content once the doc and size are known.
  useEffect(() => {
    if (!doc || !size.w) return
    const b = contentBounds(doc)
    if (!b) return
    const pad = 48
    const zoom = Math.max(0.1, Math.min(1.5, (size.w - pad * 2) / b.w, (size.h - pad * 2) / b.h))
    setCamera({
      zoom,
      x: (size.w - b.w * zoom) / 2 - b.x * zoom,
      y: (size.h - b.h * zoom) / 2 - b.y * zoom,
    })
  }, [doc, size.w, size.h])

  if (error) return <Centered>Scrawl not found.</Centered>
  if (!doc) return <Centered>Loading…</Centered>

  const onWheel = (e: Konva.KonvaEventObject<WheelEvent>) => {
    e.evt.preventDefault()
    const stage = stageRef.current
    const pointer = stage?.getPointerPosition()
    if (!pointer) return
    if (e.evt.ctrlKey || e.evt.metaKey) {
      const scaleBy = 1.05
      const newZoom = Math.min(4, Math.max(0.1, e.evt.deltaY > 0 ? camera.zoom / scaleBy : camera.zoom * scaleBy))
      const worldX = (pointer.x - camera.x) / camera.zoom
      const worldY = (pointer.y - camera.y) / camera.zoom
      setCamera({ zoom: newZoom, x: pointer.x - worldX * newZoom, y: pointer.y - worldY * newZoom })
    } else {
      setCamera((c) => ({ ...c, x: c.x - e.evt.deltaX, y: c.y - e.evt.deltaY }))
    }
  }

  return (
    <div ref={containerRef} style={{ position: 'fixed', inset: 0, background: '#f4f4f5' }}>
      <Stage
        ref={stageRef}
        width={size.w}
        height={size.h}
        x={camera.x}
        y={camera.y}
        scaleX={camera.zoom}
        scaleY={camera.zoom}
        draggable
        onWheel={onWheel}
        onDragEnd={(e) => {
          if (e.target === stageRef.current) {
            const s = stageRef.current
            setCamera((c) => ({ ...c, x: s.x(), y: s.y() }))
          }
        }}
      >
        <Layer listening={false}>
          {doc.artboards.map((ab) => (
            <StaticArtboard key={ab.id} ab={ab} />
          ))}
          {doc.elements.map((el) => (
            <StaticElement key={el.id} el={el} />
          ))}
        </Layer>
      </Stage>
      <div
        style={{
          position: 'fixed',
          top: 12,
          left: 12,
          background: 'rgba(255,255,255,0.9)',
          padding: '4px 10px',
          borderRadius: 6,
          fontFamily: '-apple-system, sans-serif',
          fontSize: 13,
          fontWeight: 600,
          color: '#333',
          pointerEvents: 'none',
        }}
      >
        {doc.title}
      </div>
    </div>
  )
}

function Centered({ children }: { children: React.ReactNode }) {
  return (
    <div
      style={{
        position: 'fixed',
        inset: 0,
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
        fontFamily: '-apple-system, sans-serif',
        color: '#666',
      }}
    >
      {children}
    </div>
  )
}
