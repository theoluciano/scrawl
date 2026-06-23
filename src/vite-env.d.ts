/// <reference types="vite/client" />
/// <reference types="vite-plugin-pwa/client" />

interface ImportMetaEnv {
  readonly VITE_PUBLISH_KEY?: string
  readonly VITE_TLDRAW_LICENSE_KEY?: string
  /** Google OAuth Web client id; enables the optional "Save to Google Drive" feature. */
  readonly VITE_GOOGLE_CLIENT_ID?: string
}
interface ImportMeta {
  readonly env: ImportMetaEnv
}
