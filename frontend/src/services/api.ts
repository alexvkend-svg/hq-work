export const API_BASE = 'http://127.0.0.1:8765'
const WS_BASE = 'ws://127.0.0.1:8765/ws'

export async function checkBackendReady(): Promise<boolean> {
  try {
    const res = await fetch(`${API_BASE}/health`)
    return res.ok
  } catch {
    return false
  }
}

export async function waitForBackend(timeoutMs = 8000): Promise<boolean> {
  const deadline = Date.now() + timeoutMs
  while (Date.now() < deadline) {
    if (await checkBackendReady()) return true
    await new Promise((r) => setTimeout(r, 350))
  }
  return false
}

export async function apiRequest<T = any>(path: string, options?: RequestInit): Promise<T> {
  const doFetch = () =>
    fetch(`${API_BASE}${path}`, {
      headers: { 'Content-Type': 'application/json', ...(options?.headers || {}) },
      ...options,
    })

  let res: Response
  try {
    res = await doFetch()
  } catch {
    const ready = await waitForBackend(6500)
    if (!ready) {
      throw new Error('Локальное ядро (127.0.0.1:8765) запускается или недоступно. Попробуйте через 1–2 сек.')
    }
    try {
      res = await doFetch()
    } catch {
      throw new Error('Не удалось подключиться к локальному бэкенду (127.0.0.1:8765).')
    }
  }

  if (!res.ok) {
    let detail = `HTTP ${res.status}`
    try {
      const data = await res.json()
      detail = data.detail || detail
    } catch {
      // ignore
    }
    throw new Error(detail)
  }
  return res.json()
}

export function connectEngineWS(
  onMessage: (msg: { type: string; data: any }) => void,
  onStatus: (connected: boolean) => void,
): () => void {
  let ws: WebSocket | null = null
  let closed = false
  let timer: ReturnType<typeof setTimeout> | null = null

  const connect = () => {
    if (closed) return
    try {
      ws = new WebSocket(WS_BASE)
      ws.onopen = () => {
        onStatus(true)
      }
      ws.onmessage = (ev) => {
        try {
          const parsed = JSON.parse(ev.data)
          onMessage(parsed)
        } catch {
          // ignore
        }
      }
      ws.onclose = () => {
        onStatus(false)
        if (!closed) {
          timer = setTimeout(connect, 2000)
        }
      }
      ws.onerror = () => {
        ws?.close()
      }
    } catch {
      onStatus(false)
      if (!closed) timer = setTimeout(connect, 2500)
    }
  }

  connect()

  return () => {
    closed = true
    if (timer) clearTimeout(timer)
    ws?.close()
  }
}
