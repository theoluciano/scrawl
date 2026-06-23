import type { ScrawlDocument } from './model/types'

// Shipped in the bundle. Good enough to stop random writes for a personal tool;
// rotate the Worker secret if it's ever abused. Real multi-user auth is out of scope.
const PUBLISH_KEY = import.meta.env.VITE_PUBLISH_KEY ?? 'dev-key'

export interface PublishResult {
  id: string
  url: string
}

/** Upload a document and get back a public, login-free share URL. */
export async function publishDocument(doc: ScrawlDocument): Promise<PublishResult> {
  const res = await fetch('/api/publish', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${PUBLISH_KEY}`,
    },
    body: JSON.stringify(doc),
  })
  if (!res.ok) {
    throw new Error(`Publish failed (${res.status}): ${await res.text()}`)
  }
  const { id } = (await res.json()) as { id: string }
  return { id, url: `${location.origin}/w/${id}` }
}

/** Update an already-published document in place, keeping the same share URL. */
export async function updatePublishedDocument(
  id: string,
  doc: ScrawlDocument,
): Promise<PublishResult> {
  const res = await fetch(`/api/doc/${id}`, {
    method: 'PUT',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${PUBLISH_KEY}`,
    },
    body: JSON.stringify(doc),
  })
  if (!res.ok) {
    throw new Error(`Update failed (${res.status}): ${await res.text()}`)
  }
  return { id, url: `${location.origin}/w/${id}` }
}

/** Delete a published document so its share link stops working. */
export async function unpublishDocument(id: string): Promise<void> {
  const res = await fetch(`/api/doc/${id}`, {
    method: 'DELETE',
    headers: { Authorization: `Bearer ${PUBLISH_KEY}` },
  })
  if (!res.ok) {
    throw new Error(`Delete failed (${res.status}): ${await res.text()}`)
  }
}

/** Fetch a published document by id (public, no auth). */
export async function fetchPublishedDocument(id: string): Promise<ScrawlDocument> {
  const res = await fetch(`/api/doc/${id}`)
  if (!res.ok) throw new Error(`Not found (${res.status})`)
  return (await res.json()) as ScrawlDocument
}
