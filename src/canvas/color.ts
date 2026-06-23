import { ACCENT, BORDER_STRONG, FILL, FILL_SOFT, TEXT } from './constants'

/** Grayscale swatches offered by the selection toolbar's color picker. */
export const COLOR_SWATCHES: { label: string; value: string }[] = [
  { label: 'White', value: FILL },
  { label: 'Light gray', value: FILL_SOFT },
  { label: 'Dark gray', value: BORDER_STRONG },
  { label: 'Black', value: ACCENT },
]

/** Scales a hex color's RGB channels down by `amount`, used to derive a stroke from a fill. */
export function darken(hex: string, amount = 0.2): string {
  const n = parseInt(hex.slice(1), 16)
  const r = Math.round(((n >> 16) & 255) * (1 - amount))
  const g = Math.round(((n >> 8) & 255) * (1 - amount))
  const b = Math.round((n & 255) * (1 - amount))
  return `#${((1 << 24) + (r << 16) + (g << 8) + b).toString(16).slice(1)}`
}

/** Splits a hex color into its [r, g, b] channels (0–255). */
function channels(hex: string): [number, number, number] {
  const n = parseInt(hex.slice(1), 16)
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255]
}

/** Blends two hex colors channel-wise; `t` is the weight toward `b` (0 = all `a`, 1 = all `b`). */
export function mix(a: string, b: string, t: number): string {
  const [ar, ag, ab] = channels(a)
  const [br, bg, bb] = channels(b)
  const r = Math.round(ar + (br - ar) * t)
  const g = Math.round(ag + (bg - ag) * t)
  const bl = Math.round(ab + (bb - ab) * t)
  return `#${((1 << 24) + (r << 16) + (g << 8) + bl).toString(16).slice(1)}`
}

/** WCAG relative luminance (0 = black, 1 = white) of a hex color. */
export function relativeLuminance(hex: string): number {
  const lin = channels(hex).map((c) => {
    const s = c / 255
    return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4
  })
  return 0.2126 * lin[0] + 0.7152 * lin[1] + 0.0722 * lin[2]
}

/** Picks dark or light label text that reads against the given background fill. */
export function readableText(bg: string): string {
  return relativeLuminance(bg) > 0.5 ? TEXT : FILL
}

/** A muted/secondary tone for placeholders that leans toward `bg` but stays legible on it. */
export function mutedText(bg: string): string {
  return mix(readableText(bg), bg, 0.45)
}
