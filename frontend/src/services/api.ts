const API_BASE = 'http://127.0.0.1:8765'
const WS_BASE = 'ws://127.0.0.1:8765/ws'

export async function apiRequest<T = any>(path: string, options?: RequestInit): Promise<T> {
  const res = await fetch(`${API_BASE}${path}`, {
    headers: { 'Content-Type': 'application/json', ...(options?.headers || {}) },
    ...options,
  })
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
