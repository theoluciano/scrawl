import { createElement, useEffect, useState } from 'react'
import type { ReactNode } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { Circle, Ellipse, Group, Image as KImage, Line, Rect, Text } from 'react-konva'
import type { Artboard, ScrawlElement } from '../model/types'
import { ICON_MAP } from './icons'
import { darken, mutedText, readableText } from './color'
import {
  ACCENT,
  BODY_FONT_PX,
  BORDER,
  BORDER_STRONG,
  CHROME_BG,
  FILL,
  FILL_SOFT,
  FONT,
  FRAME_DARK,
  FRAME_MID,
  MUTED,
  TEXT,
} from './constants'

/**
 * Icon elements draw the lucide SVG rasterized to an HTMLImageElement so they
 * render on the Konva canvas (and survive PNG export). Rendered large and
 * scaled down so icons stay crisp when zoomed in.
 */
const ICON_RASTER_SIZE = 512
const iconImageCache = new Map<string, HTMLImageElement>()

/**
 * Rasterizes a lucide icon to an HTMLImageElement and draws it on the Konva
 * canvas at (x, y). Returns null while the SVG rasterizes (first use of each
 * name/color only); pass a placeholder when something must show meanwhile.
 */
function RasterIcon({
  name,
  color,
  x = 0,
  y = 0,
  width,
  height,
  placeholder = null,
}: {
  name: string
  color: string
  x?: number
  y?: number
  width: number
  height: number
  placeholder?: ReactNode
}) {
  const cacheKey = `${name}::${color}`
  const [img, setImg] = useState(() => iconImageCache.get(cacheKey))

  useEffect(() => {
    if (iconImageCache.has(cacheKey)) return
    const IconComp = ICON_MAP[name]
    if (!IconComp) return
    const svg = renderToStaticMarkup(
      createElement(IconComp, { size: ICON_RASTER_SIZE, color }),
    )
    const image = new window.Image()
    image.onload = () => {
      iconImageCache.set(cacheKey, image)
      setImg(image)
    }
    image.src = `data:image/svg+xml;utf8,${encodeURIComponent(svg)}`
  }, [cacheKey, name, color])

  if (!img) return <>{placeholder}</>
  return <KImage image={img} x={x} y={y} width={width} height={height} />
}

function IconShape({ el }: { el: ScrawlElement }) {
  return (
    <RasterIcon
      name={el.icon ?? 'star'}
      color={el.color ?? TEXT}
      width={el.w}
      height={el.h}
      placeholder={<Rect width={el.w} height={el.h} cornerRadius={4} fill={FILL_SOFT} />}
    />
  )
}

/**
 * Pure visuals for a scrawl element, drawn relative to (0,0). Shared by editor + viewer.
 * hideLabel suppresses the label text while the HTML label editor overlays the node.
 */
export function ElementShapes({ el, hideLabel = false }: { el: ScrawlElement; hideLabel?: boolean }) {
  const { kind, w, h, label } = el
  const on = el.on ?? false
  const color = el.color

  // box/circle/triangle/diamond/image share the same fill+stroke override behavior.
  const shapeFill = color ?? FILL_SOFT
  const shapeStroke = color ? darken(color) : BORDER

  switch (kind) {
    case 'box':
      return <Rect width={w} height={h} cornerRadius={4} stroke={shapeStroke} strokeWidth={1} fill={shapeFill} />

    case 'icon':
      return <IconShape el={el} />

    case 'drawing': {
      // Normalized [0,1] path points scale to the current box, so the stroke
      // resizes with the element while its width stays constant.
      const pts = (el.points ?? []).map((v, i) => (i % 2 === 0 ? v * w : v * h))
      return (
        <Line
          points={pts}
          stroke={color ?? TEXT}
          strokeWidth={2}
          lineCap="round"
          lineJoin="round"
          tension={0.25}
          // Fatten the clickable area so the thin stroke is easy to grab/select.
          hitStrokeWidth={12}
        />
      )
    }

    case 'circle':
      return (
        <Ellipse
          x={w / 2}
          y={h / 2}
          radiusX={w / 2}
          radiusY={h / 2}
          stroke={shapeStroke}
          strokeWidth={1}
          fill={shapeFill}
        />
      )

    case 'triangle':
      return (
        <Line
          points={[w / 2, 0, w, h, 0, h]}
          closed
          stroke={shapeStroke}
          strokeWidth={1}
          fill={shapeFill}
        />
      )

    case 'diamond':
      return (
        <Line
          points={[w / 2, 0, w, h / 2, w / 2, h, 0, h / 2]}
          closed
          stroke={shapeStroke}
          strokeWidth={1}
          fill={shapeFill}
        />
      )

    case 'text':
      return hideLabel ? null : (
        <Text
          text={label || 'Text'}
          x={2}
          y={2}
          width={w - 4}
          fontFamily={FONT}
          fontSize={el.fontSize ?? 16}
          lineHeight={1.4}
          fill={color ?? (label ? TEXT : MUTED)}
          wrap="word"
        />
      )

    case 'image':
      return (
        <>
          <Rect width={w} height={h} cornerRadius={4} stroke={shapeStroke} strokeWidth={1} fill={shapeFill} />
          <Line points={[0, 0, w, h]} stroke={shapeStroke} strokeWidth={1} />
          <Line points={[w, 0, 0, h]} stroke={shapeStroke} strokeWidth={1} />
        </>
      )

    case 'button': {
      const btnFill = color ?? ACCENT
      return (
        <>
          <Rect width={w} height={h} cornerRadius={6} fill={btnFill} />
          {!hideLabel && (
            <Text
              text={label || 'Button'}
              width={w}
              height={h}
              align="center"
              verticalAlign="middle"
              fontFamily={FONT}
              fontSize={BODY_FONT_PX}
              fontStyle="500"
              fill={readableText(btnFill)}
            />
          )}
        </>
      )
    }

    case 'input': {
      const inputFill = color ?? FILL
      return (
        <>
          <Rect
            width={w}
            height={h}
            cornerRadius={6}
            stroke={color ? darken(color) : BORDER}
            strokeWidth={1}
            fill={inputFill}
          />
          {!hideLabel && (
            <Group clipX={0} clipY={0} clipWidth={w} clipHeight={h}>
              <Text
                text={label || 'Placeholder'}
                x={10}
                width={w - 20}
                height={h}
                wrap="none"
                verticalAlign="middle"
                fontFamily={FONT}
                fontSize={BODY_FONT_PX}
                fill={label ? readableText(inputFill) : mutedText(inputFill)}
              />
            </Group>
          )}
        </>
      )
    }

    case 'textarea': {
      const taFill = color ?? FILL
      return (
        <>
          <Rect
            width={w}
            height={h}
            cornerRadius={6}
            stroke={color ? darken(color) : BORDER}
            strokeWidth={1}
            fill={taFill}
          />
          {!hideLabel && (
            <Group clipX={0} clipY={0} clipWidth={w} clipHeight={h}>
              <Text
                text={label || 'Placeholder'}
                x={10}
                y={8}
                width={w - 20}
                wrap="word"
                fontFamily={FONT}
                fontSize={BODY_FONT_PX}
                lineHeight={1.4}
                fill={label ? readableText(taFill) : mutedText(taFill)}
              />
            </Group>
          )}
          {/* resize grip in the bottom-right corner, like a real textarea */}
          <Line points={[w - 5, h - 11, w - 11, h - 5]} stroke={mutedText(taFill)} strokeWidth={1} />
          <Line points={[w - 5, h - 7, w - 7, h - 5]} stroke={mutedText(taFill)} strokeWidth={1} />
        </>
      )
    }

    case 'checkbox':
      return (
        <>
          <Rect
            x={0}
            y={(h - 16) / 2}
            width={16}
            height={16}
            cornerRadius={3}
            stroke={color ?? BORDER_STRONG}
            strokeWidth={1}
          />
          {!hideLabel && (
            <Text
              text={label || 'Checkbox'}
              x={24}
              width={w - 24}
              height={h}
              verticalAlign="middle"
              fontFamily={FONT}
              fontSize={BODY_FONT_PX}
              fill={TEXT}
            />
          )}
        </>
      )

    case 'radio':
      return (
        <>
          <Circle x={8} y={h / 2} radius={8} stroke={color ?? BORDER_STRONG} strokeWidth={1} />
          {!hideLabel && (
            <Text
              text={label || 'Option'}
              x={24}
              width={w - 24}
              height={h}
              verticalAlign="middle"
              fontFamily={FONT}
              fontSize={BODY_FONT_PX}
              fill={TEXT}
            />
          )}
        </>
      )

    case 'dropdown': {
      const dropFill = color ?? FILL
      return (
        <>
          <Rect
            width={w}
            height={h}
            cornerRadius={6}
            stroke={color ? darken(color) : BORDER}
            strokeWidth={1}
            fill={dropFill}
          />
          {!hideLabel && (
            <Text
              text={label || 'Select…'}
              x={10}
              width={w - 34}
              height={h}
              verticalAlign="middle"
              fontFamily={FONT}
              fontSize={BODY_FONT_PX}
              fill={label ? readableText(dropFill) : mutedText(dropFill)}
            />
          )}
          <RasterIcon
            name="chevron-down"
            color={mutedText(dropFill)}
            x={w - 24}
            y={h / 2 - 8}
            width={16}
            height={16}
          />
        </>
      )
    }

    case 'toggle': {
      const onFill = color ?? ACCENT
      const onStroke = color ? darken(color) : ACCENT
      return (
        <>
          <Rect
            width={w}
            height={h}
            cornerRadius={h / 2}
            fill={on ? onFill : FILL}
            stroke={on ? onStroke : BORDER}
            strokeWidth={1}
          />
          <Circle
            x={on ? w - h / 2 : h / 2}
            y={h / 2}
            radius={h / 2 - 3}
            fill={on ? FILL : BORDER_STRONG}
          />
        </>
      )
    }
  }
}

/** Phone shell: dark bezel, side buttons, dynamic island + home indicator. */
function MobileFrame({ w, h }: { w: number; h: number }) {
  const B = 12 // bezel thickness
  return (
    <>
      {/* side buttons (drawn first so the shell overlaps their inner edge) */}
      <Rect x={-B - 3} y={140} width={6} height={36} cornerRadius={2} fill={FRAME_MID} />
      <Rect x={-B - 3} y={188} width={6} height={58} cornerRadius={2} fill={FRAME_MID} />
      <Rect x={w + B - 3} y={170} width={6} height={72} cornerRadius={2} fill={FRAME_MID} />
      <Rect
        x={-B}
        y={-B}
        width={w + B * 2}
        height={h + B * 2}
        cornerRadius={46}
        fill={FRAME_DARK}
        shadowColor="#000000"
        shadowOpacity={0.18}
        shadowBlur={18}
        shadowOffsetY={6}
      />
      <Rect width={w} height={h} cornerRadius={34} fill={FILL} />
      <Rect x={w / 2 - 45} y={12} width={90} height={26} cornerRadius={13} fill={FRAME_DARK} />
      <Rect x={w / 2 - 60} y={h - 12} width={120} height={5} cornerRadius={2.5} fill="#d4d4d8" />
    </>
  )
}

/** Monitor: dark bezel with a stand below the screen. */
function DesktopFrame({ w, h }: { w: number; h: number }) {
  const B = 14 // bezel thickness
  return (
    <>
      <Rect x={w / 2 - 32} y={h + B - 2} width={64} height={38} fill={FRAME_MID} />
      <Rect x={w / 2 - 110} y={h + B + 34} width={220} height={14} cornerRadius={7} fill={FRAME_MID} />
      <Rect
        x={-B}
        y={-B}
        width={w + B * 2}
        height={h + B * 2}
        cornerRadius={18}
        fill={FRAME_DARK}
        shadowColor="#000000"
        shadowOpacity={0.16}
        shadowBlur={18}
        shadowOffsetY={6}
      />
      <Rect width={w} height={h} cornerRadius={4} fill={FILL} />
    </>
  )
}

/** Browser window: chrome bar with traffic lights and a URL pill above the page. */
function BrowserFrame({ w, h }: { w: number; h: number }) {
  const T = 44 // chrome bar height
  const R = 12 // window corner radius
  return (
    <>
      <Rect
        y={-T}
        width={w}
        height={h + T}
        cornerRadius={R}
        fill={FILL}
        shadowColor="#000000"
        shadowOpacity={0.12}
        shadowBlur={16}
        shadowOffsetY={5}
      />
      <Rect y={-T} width={w} height={T} cornerRadius={[R, R, 0, 0]} fill={CHROME_BG} />
      <Line points={[0, 0, w, 0]} stroke={BORDER} strokeWidth={1} />
      <Circle x={22} y={-T / 2} radius={5.5} fill="#ff5f57" />
      <Circle x={42} y={-T / 2} radius={5.5} fill="#febc2e" />
      <Circle x={62} y={-T / 2} radius={5.5} fill="#28c840" />
      <Rect
        x={84}
        y={-T / 2 - 12}
        width={w - 100}
        height={24}
        cornerRadius={12}
        fill={FILL}
        stroke={BORDER}
        strokeWidth={1}
      />
      <Text
        text="example.com"
        x={100}
        y={-T / 2 - 12}
        height={24}
        verticalAlign="middle"
        fontFamily={FONT}
        fontSize={11.5}
        fill={MUTED}
      />
      <Rect y={-T} width={w} height={h + T} cornerRadius={R} stroke={BORDER} strokeWidth={1} />
    </>
  )
}

/** Pure visuals for an artboard/screen frame, drawn relative to (0,0). */
export function ArtboardShapes({ ab }: { ab: Artboard }) {
  const framed = ab.showFrame !== false
  const labelY = framed ? { mobile: -36, desktop: -38, browser: -68 }[ab.frame] : -22
  return (
    <>
      <Text text={ab.name} y={labelY} fontFamily={FONT} fontSize={13} fontStyle="600" fill={MUTED} />
      {!framed ? (
        <Rect
          width={ab.w}
          height={ab.h}
          fill={FILL}
          stroke={BORDER}
          strokeWidth={1}
          shadowColor="#000000"
          shadowOpacity={0.06}
          shadowBlur={8}
          shadowOffsetY={2}
        />
      ) : (
        <>
          {ab.frame === 'mobile' && <MobileFrame w={ab.w} h={ab.h} />}
          {ab.frame === 'desktop' && <DesktopFrame w={ab.w} h={ab.h} />}
          {ab.frame === 'browser' && <BrowserFrame w={ab.w} h={ab.h} />}
        </>
      )}
    </>
  )
}

/** Element wrapped in a positioned group (used by the read-only viewer). */
export function StaticElement({ el }: { el: ScrawlElement }) {
  return (
    <Group x={el.x} y={el.y}>
      <ElementShapes el={el} />
    </Group>
  )
}

export function StaticArtboard({ ab }: { ab: Artboard }) {
  return (
    <Group x={ab.x} y={ab.y}>
      <ArtboardShapes ab={ab} />
    </Group>
  )
}
