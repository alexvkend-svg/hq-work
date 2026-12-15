/// <reference types="vite/client" />

declare const __APP_VERSION__: string

interface UpdateAvailablePayload {
  count: number
  summary: string
  branch: string
}

interface UpdateProgressPayload {
  stage: string
  detail?: string
}

interface UpdateActionResult {
  ok: boolean
  available?: boolean
  count?: number
  summary?: string
  message?: string
  error?: string
}

interface HqElectronBridge {
  platform: string
  openExternal: (url: string) => Promise<void>
  checkUpdates?: () => Promise<UpdateActionResult>
  applyUpdate?: () => Promise<UpdateActionResult>
  pushUpdate?: () => Promise<UpdateActionResult>
  onUpdateAvailable?: (cb: (payload: UpdateAvailablePayload) => void) => () => void
  onUpdateProgress?: (cb: (payload: UpdateProgressPayload) => void) => () => void
  onBackendError?: (cb: (message: string) => void) => () => void
  getBackendError?: () => Promise<string>
}

interface Window {
  hqElectron?: HqElectronBridge
}

declare namespace JSX {
  interface IntrinsicElements {
    webview: React.DetailedHTMLProps<React.HTMLAttributes<HTMLElement> & { src?: string }, HTMLElement>
  }
}
