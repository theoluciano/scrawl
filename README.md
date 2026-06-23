# Scrawl

A minimal, focused wireframing tool — drag low-fi UI elements onto artboards to mock up screens,
then **Publish** to a public, login-free share link. A web app (installable as a PWA), built on
**react-konva** (MIT, no watermark, no fee) with a Cloudflare Worker + KV for sharing.

## What it does

- **Infinite canvas** with pan (drag empty space) / zoom (⌘-scroll or the zoom controls).
- **Element palette**: artboards (mobile / desktop / browser), basics (box / text / image),
  form controls (button, input, checkbox, radio, dropdown, toggle), and containers (card, modal).
  Double-click an element to edit its label.
- **Editing**: multi-select (shift-click), drag with **snapping + alignment guides**, resize handles,
  **undo/redo** (⌘Z / ⌘⇧Z), delete (⌫).
- **Local autosave** to the browser (localStorage) — your work survives reloads.
- **Export** the canvas as JSON (re-importable) or PNG.
- **Publish** → uploads the document and copies a public read-only URL (`/w/<id>`) anyone can open.
- **Google Drive** (optional) → save/reopen scrawls in your own Drive; off unless a Google client id
  is configured (see below). When a shared scrawl is also saved to Drive, its share link is **bound
  to that Drive file**: delete the file from your Drive and the share link is retired automatically
  the next time you open the app with Drive connected — so you don't have to delete it in two places.

## Project layout

```
src/
  model/
    types.ts          # WFDocument / Artboard / WFElement / Camera
    palette.ts        # the element + artboard palette specs
    document.ts       # new doc, content-bounds helpers
  store/
    useStore.ts       # Zustand store: doc, selection, camera, undo/redo, localStorage persist
  canvas/
    Canvas.tsx        # interactive Konva stage: pan/zoom, select, drag+snap, transform, keys
    shapes.tsx        # Konva renderers per element kind + artboards (shared with viewer)
    snapping.ts       # edge/center snapping
    LabelEditor.tsx   # HTML overlay for editing labels
    constants.ts, stageHandle.ts
  editor/Editor.tsx   # sidebar (title, actions, palette) + canvas + zoom controls
  viewer/Viewer.tsx   # read-only render of a published doc (fit, pan/zoom to look around)
  editor/DriveMenu.tsx # optional Google Drive panel (connect, save, reopen)
  api.ts              # publish / fetch client (KV share links)
  drive.ts            # optional Google Drive client (browser OAuth, drive.file scope)
worker/index.ts       # Cloudflare Worker (Hono): /api/publish, /api/doc/:id, serves the SPA
wrangler.toml         # Worker config: KV namespace + static assets + SPA fallback
```

The Konva shape renderers in `canvas/shapes.tsx` are shared by the editor and the public viewer, so
both render identical output.

## Develop

```bash
npm install
npm run dev          # Vite dev server (editor) at http://localhost:5173
# in a second terminal, for the publish backend:
npm run worker:dev   # wrangler dev at :8787 (Vite proxies /api → here)
```

## Test the full app locally (one origin)

```bash
npm run build        # type-check + build the SPA into dist/
npm run worker:dev   # serves SPA + API + simulated KV at http://localhost:8787
```

Open http://localhost:8787 — drop elements, then **Publish** and open the returned `/w/<id>` link.

## Deploy (Cloudflare, free tier)

```bash
npx wrangler kv namespace create SCRAWLS     # then put the printed id in wrangler.toml
npx wrangler secret put PUBLISH_KEY          # set a real publish secret
VITE_PUBLISH_KEY=<same-secret> npm run build  # bake the matching key into the SPA
npx wrangler deploy
```

The Worker serves the app and the publish API from one URL. **Install** it from the browser
("Install app" / Add to Dock) for a standalone, dock-icon PWA.

## Optional: Google Drive storage

A second, opt-in way to store scrawls — in the user's **own** Google Drive — alongside the KV share
links. It uses the browser-side Google Identity Services token flow, so there's no server, no client
secret, and no change to the Worker. Scope is `drive.file`: the app only ever sees files it created,
and files stay user-owned and visible/shareable in Drive.

**Drive controls a share's lifetime.** A share link published while the canvas is saved to a Drive
file remembers that file's id (and a save-after-share binds it too). On load — once Drive
reconnects — the app stops referencing any file that's no longer active in your Drive: a file you've
**trashed or removed** (trash counts — it's how you normally delete in Drive) has its share link
deleted from KV and dropped from the list, and if the open canvas was associated with that file the
association is cleared too (so the app won't offer to "Update" a trashed file). The cleanup is *lazy*
(it happens on your next visit, not the instant you delete), and only applies to shares tied to a
Drive file: a scrawl shared without Drive has no binding and is still removed by hand from the **My
shared scrawls** list. You can also delete any individual share link manually there, exactly as
before — you just don't have to.

Set it up once in [Google Cloud Console](https://console.cloud.google.com/):

1. Create (or pick) a project and enable the **Google Drive API**.
2. Configure the **OAuth consent screen** (External; add yourself as a test user).
3. Create an **OAuth client ID** of type **Web application**. Under *Authorized JavaScript origins*
   add the origins you'll use — e.g. `http://localhost:8787` for local and your deployed URL.
4. Build with the client id baked in:

   ```bash
   VITE_GOOGLE_CLIENT_ID=<your-client-id>.apps.googleusercontent.com npm run build
   ```

The **cloud icon** in the top bar appears only when `VITE_GOOGLE_CLIENT_ID` is set. Click it to
connect, then *Save to Drive* / reopen saved scrawls. The **Folder** field controls where new
scrawls land — a `/`-separated path the app find-or-creates (e.g. `Wireframes/Scrawl`), or blank for
My Drive root. Because the scope is `drive.file`, these are always folders the app created, not
pre-existing Drive folders; it applies to new saves, while updates stay where the file already is. Tokens live in memory and last ~1 hour, but
once a user has connected once the app silently re-acquires a token on load (no consent screen, no
click) as long as their Google session is alive — so reconnecting is invisible in normal use.
Explicitly disconnecting turns that off until they connect again. There's no refresh token (that
would require a server + client secret), which is the only reason a manual Connect can ever recur.

## Notes

- The publish key is shipped in the client bundle — enough to stop random writes for a personal tool.
  Rotate the Worker secret if it's ever abused; real multi-user auth is out of scope.
- The canvas is plain react-konva (MIT) — no watermark, no license key, no fee.
