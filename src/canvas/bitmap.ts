/**
 * Clipboard bitmaps (screenshots) → something a scrawl document can hold.
 *
 * A document travels as one JSON blob — localStorage, a KV share link (the Worker
 * caps a payload at 5MB), a Drive file — so a pasted bitmap is stored inline as a
 * data URL, downscaled and re-encoded to keep that payload sane. Whichever of the
 * two is smaller wins, so an already-small screenshot is never recompressed for
 * nothing.
 */

/** Longest edge (px) a stored bitmap is downscaled to. A 2x screenshot lands near this. */
const MAX_STORED_EDGE = 1600

/** Size below which an unscaled bitmap is kept as-is: no re-encode, no quality loss. */
const KEEP_VERBATIM_BYTES = 250_000

/** Longest edge (world px) a freshly pasted image is placed at; resize from there. */
const MAX_PLACED_EDGE = 720

const ENCODE_QUALITY = 0.92

export interface Bitmap {
  /** Self-contained data URL — webp where the browser can encode it, else the original bytes. */
  src: string
  /** Pixel size of the stored bitmap (not its size on the canvas). */
  w: number
  h: number
}

/**
 * The first image in a paste's clipboard payload, or null if it holds none (plain
 * text, files that aren't images). An index loop, not iteration: DataTransferItemList
 * isn't iterable everywhere.
 */
export function imageBlobFrom(data: DataTransfer | null): Blob | null {
  if (!data) return null
  for (let i = 0; i < data.items.length; i++) {
    const item = data.items[i]
    if (item.kind !== 'file' || !item.type.startsWith('image/')) continue
    const file = item.getAsFile()
    if (file) return file
  }
  return null
}

/** Decode a clipboard image and return the bitmap to store on the element. */
export async function bitmapFromBlob(blob: Blob): Promise<Bitmap> {
  // Decode through an object URL rather than a data URL: base64-ing a multi-megabyte
  // screenshot only to throw the string away is the most expensive step there is.
  const url = URL.createObjectURL(blob)
  const img = await loadImage(url).finally(() => URL.revokeObjectURL(url))
  const nw = img.naturalWidth
  const nh = img.naturalHeight
  if (!nw || !nh) throw new Error('the image has no size')

  const { w, h } = capEdge(nw, nh, MAX_STORED_EDGE)
  const scaled = w !== nw || h !== nh
  const encoded = !scaled && blob.size <= KEEP_VERBATIM_BYTES ? null : encode(img, w, h)
  // Re-encoding isn't always a win — a flat PNG screenshot can beat webp — so keep
  // whichever is smaller. The original's data URL is ~4/3 its bytes, which is enough
  // to compare against without paying for the encode to find out.
  if (!encoded || encoded.length >= Math.ceil(blob.size / 3) * 4) {
    return { src: await readAsDataUrl(blob), w: nw, h: nh }
  }
  return { src: encoded, w, h }
}

/** The box a pasted bitmap is first placed at: its pixel size, capped to MAX_PLACED_EDGE. */
export function placedSize({ w, h }: Bitmap): { w: number; h: number } {
  return capEdge(w, h, MAX_PLACED_EDGE)
}

/** Scale w×h down (never up) until its longest edge fits maxEdge, keeping the aspect ratio. */
function capEdge(w: number, h: number, maxEdge: number): { w: number; h: number } {
  const scale = Math.min(1, maxEdge / Math.max(w, h))
  return { w: Math.max(1, Math.round(w * scale)), h: Math.max(1, Math.round(h * scale)) }
}

/** Draw the image at w×h and encode it, or null if the 2D context is unavailable. */
function encode(img: HTMLImageElement, w: number, h: number): string | null {
  const canvas = document.createElement('canvas')
  canvas.width = w
  canvas.height = h
  const ctx = canvas.getContext('2d')
  if (!ctx) return null
  ctx.drawImage(img, 0, 0, w, h)
  // toDataURL falls back to png on browsers that can't encode webp, which is fine.
  return canvas.toDataURL('image/webp', ENCODE_QUALITY)
}

function readAsDataUrl(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader()
    reader.onload = () => resolve(String(reader.result))
    reader.onerror = () => reject(new Error("the clipboard image couldn't be read"))
    reader.readAsDataURL(blob)
  })
}

function loadImage(src: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new window.Image()
    img.onload = () => resolve(img)
    img.onerror = () => reject(new Error("the clipboard image couldn't be decoded"))
    img.src = src
  })
}
