import { nanoid } from 'nanoid'
import type { ScrawlDocument } from './model/types'

// Optional Google Drive backend. Lets a user save/load their own scrawls to their
// own Drive, alongside (not replacing) the anonymous KV share links in api.ts.
//
// Auth is the browser-side Google Identity Services token flow — no client secret,
// no server. Tokens are short-lived (~1h) and held in memory only, so "Connect"
// reappears occasionally; that is the expected tradeoff for a backend-less Drive.
//
// Scope is drive.file: the app can only see files it created, files stay user-owned
// and visible/shareable in the user's Drive, and it avoids Google's restricted-scope
// security review.

const CLIENT_ID = import.meta.env.VITE_GOOGLE_CLIENT_ID ?? ''
const SCOPE = 'https://www.googleapis.com/auth/drive.file'
const GSI_SRC = 'https://accounts.google.com/gsi/client'

// appProperties marker so listScrawls() only surfaces our own files.
const APP_TAG = 'scrawl'

const UPLOAD_URL = 'https://www.googleapis.com/upload/drive/v3/files'
const FILES_URL = 'https://www.googleapis.com/drive/v3/files'

export interface DriveFileRef {
  id: string
  name: string
  /** RFC 3339 timestamp of the last modification, when known. */
  modifiedTime?: string
}

/** Whether a Google client id was provided at build time. Drive UI hides itself otherwise. */
export function driveConfigured(): boolean {
  return CLIENT_ID.length > 0
}

// ---- Google Identity Services token flow ----

interface TokenResponse {
  access_token?: string
  expires_in?: number
  error?: string
}
interface TokenClient {
  callback: (resp: TokenResponse) => void
  requestAccessToken: (opts?: { prompt?: '' | 'consent' }) => void
}
interface GoogleOAuth2 {
  initTokenClient: (cfg: {
    client_id: string
    scope: string
    callback: (resp: TokenResponse) => void
  }) => TokenClient
  revoke: (token: string, done?: () => void) => void
}
function oauth2(): GoogleOAuth2 {
  const g = (window as unknown as { google?: { accounts?: { oauth2?: GoogleOAuth2 } } }).google
  const o = g?.accounts?.oauth2
  if (!o) throw new Error('Google Identity Services not loaded')
  return o
}

let gsiPromise: Promise<void> | null = null
function loadGsi(): Promise<void> {
  if (gsiPromise) return gsiPromise
  gsiPromise = new Promise((resolve, reject) => {
    const existing = (window as unknown as { google?: { accounts?: { oauth2?: unknown } } }).google
    if (existing?.accounts?.oauth2) return resolve()
    const s = document.createElement('script')
    s.src = GSI_SRC
    s.async = true
    s.defer = true
    s.onload = () => resolve()
    s.onerror = () => reject(new Error('Failed to load Google sign-in'))
    document.head.appendChild(s)
  })
  return gsiPromise
}

let tokenClient: TokenClient | null = null
let accessToken: string | null = null
let tokenExpiry = 0 // epoch ms

/** True while we hold a token with comfortable headroom before expiry. */
export function isConnected(): boolean {
  return !!accessToken && Date.now() < tokenExpiry - 60_000
}

function requestToken(prompt: '' | 'consent'): Promise<string> {
  return new Promise((resolve, reject) => {
    loadGsi()
      .then(() => {
        if (!tokenClient) {
          tokenClient = oauth2().initTokenClient({
            client_id: CLIENT_ID,
            scope: SCOPE,
            callback: () => {}, // replaced per request below
          })
        }
        tokenClient.callback = (resp) => {
          if (resp.error || !resp.access_token) {
            return reject(new Error(resp.error || 'Authorization failed'))
          }
          accessToken = resp.access_token
          tokenExpiry = Date.now() + (resp.expires_in ?? 3600) * 1000
          resolve(accessToken)
        }
        tokenClient.requestAccessToken({ prompt })
      })
      .catch(reject)
  })
}

/**
 * Ensure a usable token. Callers run inside a click handler, so prompting here is
 * allowed by the popup blocker. Re-grants silently once consent has been given.
 */
async function token(): Promise<string> {
  if (isConnected()) return accessToken as string
  return requestToken('')
}

/** Explicit user-initiated connect (shows the Google consent screen the first time). */
export async function connect(): Promise<void> {
  await requestToken('')
}

/**
 * Try to acquire a token with no visible UI — for reconnecting on app load once the
 * user has consented before. Succeeds only if their Google session is still alive;
 * resolves false (never throws) otherwise, so callers can quietly fall back to Connect.
 */
export async function reconnectSilently(): Promise<boolean> {
  if (!driveConfigured() || isConnected()) return isConnected()
  try {
    await requestToken('')
    return true
  } catch {
    return false
  }
}

/** Drop the in-memory token and revoke it with Google. */
export function disconnect(): void {
  if (accessToken) {
    try {
      oauth2().revoke(accessToken)
    } catch {
      // GSI not loaded — nothing to revoke.
    }
  }
  accessToken = null
  tokenExpiry = 0
  folderCache.clear()
}

// ---- Folder resolution ----

const FOLDER_MIME = 'application/vnd.google-apps.folder'

// path → folder id, so repeated saves in a session don't re-walk the tree. Keyed by
// the cumulative path ("a", "a/b") and cleared on disconnect (ids are account-scoped).
const folderCache = new Map<string, string>()

// Drive query strings wrap values in single quotes; escape any in the name itself.
const escapeQ = (s: string) => s.replace(/\\/g, '\\\\').replace(/'/g, "\\'")

async function findOrCreateFolder(name: string, parentId: string): Promise<string> {
  const accessTok = await token()
  const params = new URLSearchParams({
    q: `mimeType='${FOLDER_MIME}' and name='${escapeQ(name)}' and '${parentId}' in parents and trashed=false`,
    fields: 'files(id)',
    pageSize: '1',
  })
  const found = await fetch(`${FILES_URL}?${params}`, {
    headers: { Authorization: `Bearer ${accessTok}` },
  })
  if (!found.ok) throw new Error(`Drive folder lookup failed (${found.status}): ${await found.text()}`)
  const data = (await found.json()) as { files?: { id: string }[] }
  if (data.files?.length) return data.files[0].id

  // drive.file only sees folders this app created, so a miss means we make our own.
  const created = await fetch(`${FILES_URL}?fields=id`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${accessTok}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({
      name,
      mimeType: FOLDER_MIME,
      parents: [parentId],
      appProperties: { [APP_TAG]: 'true' },
    }),
  })
  if (!created.ok) throw new Error(`Drive folder create failed (${created.status}): ${await created.text()}`)
  return ((await created.json()) as { id: string }).id
}

/**
 * Resolve a "/"-separated folder path to a Drive folder id, creating any missing
 * segments. Empty/blank path → undefined (i.e. save to My Drive root).
 */
export async function resolveFolderId(path: string): Promise<string | undefined> {
  const segments = path.split('/').map((s) => s.trim()).filter(Boolean)
  if (!segments.length) return undefined
  let parent = 'root'
  let accum = ''
  for (const seg of segments) {
    accum = accum ? `${accum}/${seg}` : seg
    let id = folderCache.get(accum)
    if (!id) {
      id = await findOrCreateFolder(seg, parent)
      folderCache.set(accum, id)
    }
    parent = id
  }
  return parent
}

// ---- Drive REST operations ----

/**
 * Create a new scrawl file, or overwrite the existing one when fileId is given.
 * folderPath only applies on create — updates keep the file where it already lives.
 */
export async function saveToDrive(
  doc: ScrawlDocument,
  fileId?: string,
  folderPath?: string,
): Promise<DriveFileRef> {
  const accessTok = await token()
  const name = `${doc.title || 'Untitled'}.scrawl.json`
  const metadata: Record<string, unknown> = { name, mimeType: 'application/json' }
  if (!fileId) {
    metadata.appProperties = { [APP_TAG]: 'true' }
    const folderId = folderPath ? await resolveFolderId(folderPath) : undefined
    if (folderId) metadata.parents = [folderId]
  }
  const boundary = `----scrawl${nanoid(16)}`
  const body =
    `--${boundary}\r\n` +
    'Content-Type: application/json; charset=UTF-8\r\n\r\n' +
    `${JSON.stringify(metadata)}\r\n` +
    `--${boundary}\r\n` +
    'Content-Type: application/json\r\n\r\n' +
    `${JSON.stringify(doc)}\r\n` +
    `--${boundary}--`

  const path = fileId ? `${UPLOAD_URL}/${fileId}` : UPLOAD_URL
  const res = await fetch(`${path}?uploadType=multipart&fields=id,name,modifiedTime`, {
    method: fileId ? 'PATCH' : 'POST',
    headers: {
      Authorization: `Bearer ${accessTok}`,
      'Content-Type': `multipart/related; boundary=${boundary}`,
    },
    body,
  })
  if (!res.ok) throw new Error(`Drive save failed (${res.status}): ${await res.text()}`)
  const f = (await res.json()) as DriveFileRef
  return { id: f.id, name: f.name, modifiedTime: f.modifiedTime }
}

/** List the scrawls this app has saved to the user's Drive, newest first. */
export async function listScrawls(): Promise<DriveFileRef[]> {
  const accessTok = await token()
  const params = new URLSearchParams({
    // Exclude folders: we tag the folders we create with the same marker, so without
    // this filter they'd show up in the list alongside the actual scrawl files.
    q: `appProperties has { key='${APP_TAG}' and value='true' } and mimeType != '${FOLDER_MIME}' and trashed=false`,
    fields: 'files(id,name,modifiedTime)',
    orderBy: 'modifiedTime desc',
    pageSize: '50',
  })
  const res = await fetch(`${FILES_URL}?${params}`, {
    headers: { Authorization: `Bearer ${accessTok}` },
  })
  if (!res.ok) throw new Error(`Drive list failed (${res.status}): ${await res.text()}`)
  const data = (await res.json()) as { files?: DriveFileRef[] }
  return data.files ?? []
}

/** Fetch and parse a scrawl document by its Drive file id. */
export async function loadFromDrive(fileId: string): Promise<ScrawlDocument> {
  const accessTok = await token()
  const res = await fetch(`${FILES_URL}/${fileId}?alt=media`, {
    headers: { Authorization: `Bearer ${accessTok}` },
  })
  if (!res.ok) throw new Error(`Drive load failed (${res.status}): ${await res.text()}`)
  return (await res.json()) as ScrawlDocument
}

/**
 * Whether a Drive file is still an active file the app should keep referencing.
 * A file the user has moved to the trash is no longer active (and neither is one
 * that's been permanently removed, 404) — both mean the app should stop pointing
 * at it: drop its share link and any local association. Throws on transient/auth
 * errors so callers can leave things untouched rather than act on a network blip.
 */
export async function driveFileActive(fileId: string): Promise<boolean> {
  const accessTok = await token()
  const res = await fetch(`${FILES_URL}/${fileId}?fields=id,trashed`, {
    headers: { Authorization: `Bearer ${accessTok}` },
  })
  if (res.status === 404) return false
  if (!res.ok) throw new Error(`Drive check failed (${res.status}): ${await res.text()}`)
  const data = (await res.json()) as { trashed?: boolean }
  return !data.trashed
}

/** Move a scrawl file to the user's Drive trash. */
export async function removeFromDrive(fileId: string): Promise<void> {
  const accessTok = await token()
  const res = await fetch(`${FILES_URL}/${fileId}`, {
    method: 'DELETE',
    headers: { Authorization: `Bearer ${accessTok}` },
  })
  if (!res.ok && res.status !== 404) {
    throw new Error(`Drive delete failed (${res.status}): ${await res.text()}`)
  }
}
