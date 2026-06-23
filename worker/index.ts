import { Hono } from 'hono'
import { nanoid } from 'nanoid'

interface Bindings {
  SCRAWLS: R2Bucket
  ASSETS: Fetcher
  PUBLISH_KEY: string
}

const MAX_BYTES = 5_000_000
const ID_RE = /^[A-Za-z0-9_-]{6,32}$/

const app = new Hono<{ Bindings: Bindings }>()

// Publish a document → returns a short id. Write requires the shared key.
app.post('/api/publish', async (c) => {
  if (c.req.header('Authorization') !== `Bearer ${c.env.PUBLISH_KEY}`) {
    return c.text('Unauthorized', 401)
  }
  const body = await c.req.text()
  if (body.length > MAX_BYTES) return c.text('Payload too large', 413)
  try {
    JSON.parse(body) // reject non-JSON
  } catch {
    return c.text('Invalid JSON', 400)
  }
  const id = nanoid(10)
  await c.env.SCRAWLS.put(`w/${id}.json`, body, {
    httpMetadata: { contentType: 'application/json' },
  })
  return c.json({ id })
})

// Update in place — overwrites an existing share so its link stays the same.
// Requires the same key as publishing. PUT to a missing id re-creates it there.
app.put('/api/doc/:id', async (c) => {
  if (c.req.header('Authorization') !== `Bearer ${c.env.PUBLISH_KEY}`) {
    return c.text('Unauthorized', 401)
  }
  const id = c.req.param('id')
  if (!ID_RE.test(id)) return c.text('Bad id', 400)
  const body = await c.req.text()
  if (body.length > MAX_BYTES) return c.text('Payload too large', 413)
  try {
    JSON.parse(body) // reject non-JSON
  } catch {
    return c.text('Invalid JSON', 400)
  }
  await c.env.SCRAWLS.put(`w/${id}.json`, body, {
    httpMetadata: { contentType: 'application/json' },
  })
  return c.json({ id })
})

// Unpublish — kills the share link. Requires the same key as publishing.
app.delete('/api/doc/:id', async (c) => {
  if (c.req.header('Authorization') !== `Bearer ${c.env.PUBLISH_KEY}`) {
    return c.text('Unauthorized', 401)
  }
  const id = c.req.param('id')
  if (!ID_RE.test(id)) return c.text('Bad id', 400)
  await c.env.SCRAWLS.delete(`w/${id}.json`)
  return c.body(null, 204)
})

// Public read — no auth, anyone with the link.
app.get('/api/doc/:id', async (c) => {
  const id = c.req.param('id')
  if (!ID_RE.test(id)) return c.text('Bad id', 400)
  const obj = await c.env.SCRAWLS.get(`w/${id}.json`)
  if (!obj) return c.text('Not found', 404)
  return new Response(obj.body, {
    headers: {
      'Content-Type': 'application/json',
      'Cache-Control': 'public, max-age=60',
    },
  })
})

// Everything else → the static SPA (assets binding handles SPA fallback to index.html).
app.all('*', (c) => c.env.ASSETS.fetch(c.req.raw))

export default app
