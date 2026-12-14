export const LOCAL_AI_DEFAULT_URL = 'http://127.0.0.1:8080'
export const LOCAL_AI_URL_KEY = 'hq_local_ai_url'
export const LOCAL_AI_SYSTEM_PROMPT_KEY = 'hq_local_ai_system_prompt'
export const LOCAL_AI_FAST_REPLY_KEY = 'hq_local_ai_fast_reply'
export const LOCAL_AI_URL_CHANGED_EVENT = 'hq-local-ai-url-changed'

export interface LocalAIHealthResult {
  ok: boolean
  modelId: string
  modelName: string
}

export function normalizeLocalAiUrl(raw: string): string {
  const trimmed = (raw || '').trim().replace(/\/+$/, '')
  return trimmed || LOCAL_AI_DEFAULT_URL
}

export function getLocalAiUrl(): string {
  try {
    return normalizeLocalAiUrl(localStorage.getItem(LOCAL_AI_URL_KEY) || '')
  } catch {
    return LOCAL_AI_DEFAULT_URL
  }
}

export function setLocalAiUrl(url: string): string {
  const normalized = normalizeLocalAiUrl(url)
  try {
    localStorage.setItem(LOCAL_AI_URL_KEY, normalized)
    window.dispatchEvent(new CustomEvent(LOCAL_AI_URL_CHANGED_EVENT, { detail: normalized }))
  } catch {
    // ignore
  }
  return normalized
}

export function getLocalAiSystemPrompt(): string {
  try {
    return localStorage.getItem(LOCAL_AI_SYSTEM_PROMPT_KEY) || ''
  } catch {
    return ''
  }
}

export function setLocalAiSystemPrompt(prompt: string): void {
  try {
    localStorage.setItem(LOCAL_AI_SYSTEM_PROMPT_KEY, prompt)
  } catch {
    // ignore
  }
}

export function getLocalAiFastReply(): boolean {
  try {
    const val = localStorage.getItem(LOCAL_AI_FAST_REPLY_KEY)
    return val === null ? true : val === 'true'
  } catch {
    return true
  }
}

export function setLocalAiFastReply(enabled: boolean): void {
  try {
    localStorage.setItem(LOCAL_AI_FAST_REPLY_KEY, enabled ? 'true' : 'false')
  } catch {
    // ignore
  }
}

function formatModelDisplayName(rawId: string): string {
  if (!rawId) return 'llama-server'
  const base = rawId.split(/[\\/]/).pop() || rawId
  return base.replace(/\.gguf$/i, '') || 'llama-server'
}

export async function checkLocalAiHealth(baseUrl = getLocalAiUrl()): Promise<LocalAIHealthResult> {
  const cleanBase = normalizeLocalAiUrl(baseUrl)
  const ctrl = new AbortController()
  const timer = setTimeout(() => ctrl.abort(), 1500)

  try {
    const healthResp = await fetch(`${cleanBase}/health`, {
      method: 'GET',
      signal: ctrl.signal,
      cache: 'no-store',
    })
    clearTimeout(timer)

    if (healthResp.status !== 200) {
      return { ok: false, modelId: '', modelName: '' }
    }

    let modelId = 'local-model'
    let modelName = 'llama-server'

    const modelCtrl = new AbortController()
    const modelTimer = setTimeout(() => modelCtrl.abort(), 1500)
    try {
      const modelsResp = await fetch(`${cleanBase}/v1/models`, {
        method: 'GET',
        signal: modelCtrl.signal,
        cache: 'no-store',
      })
      clearTimeout(modelTimer)
      if (modelsResp.ok) {
        const data = await modelsResp.json()
        const firstId =
          data?.data?.[0]?.id ||
          data?.models?.[0]?.model ||
          data?.models?.[0]?.name ||
          ''
        if (firstId) {
          modelId = firstId
          modelName = formatModelDisplayName(firstId)
        }
      }
    } catch {
      clearTimeout(modelTimer)
    }

    return { ok: true, modelId, modelName }
  } catch {
    clearTimeout(timer)
    return { ok: false, modelId: '', modelName: '' }
  }
}

export interface StreamLocalAIChatParams {
  baseUrl?: string
  modelId?: string
  messages: { role: 'user' | 'assistant'; content: string }[]
  systemPrompt?: string
  fastReply?: boolean
  signal?: AbortSignal
  onDelta: (chunk: string) => void
}

export async function streamLocalAiChat({
  baseUrl,
  modelId,
  messages,
  systemPrompt = '',
  fastReply = true,
  signal,
  onDelta,
}: StreamLocalAIChatParams): Promise<void> {
  const cleanBase = normalizeLocalAiUrl(baseUrl || getLocalAiUrl())

  const payloadMessages: { role: 'system' | 'user' | 'assistant'; content: string }[] = []
  const sys = systemPrompt.trim()
  if (sys) {
    payloadMessages.push({ role: 'system', content: sys })
  }

  messages.forEach((m, idx) => {
    const isLastUser = idx === messages.length - 1 && m.role === 'user'
    let content = m.content
    if (isLastUser && fastReply && !content.trimEnd().endsWith('/no_think')) {
      content = `${content.trimEnd()}\n/no_think`
    }
    payloadMessages.push({ role: m.role, content })
  })

  const resp = await fetch(`${cleanBase}/v1/chat/completions`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    signal,
    body: JSON.stringify({
      model: modelId || 'local-model',
      messages: payloadMessages,
      stream: true,
    }),
  })

  if (!resp.ok || !resp.body) {
    throw new Error(`HTTP ${resp.status}`)
  }

  const reader = resp.body.getReader()
  const decoder = new TextDecoder()
  let buffer = ''

  while (true) {
    const { done, value } = await reader.read()
    if (done) break

    buffer += decoder.decode(value, { stream: true })
    const lines = buffer.split('\n')
    buffer = lines.pop() || ''

    for (const rawLine of lines) {
      const line = rawLine.trim()
      if (!line.startsWith('data:')) continue
      const dataStr = line.slice(5).trim()
      if (!dataStr || dataStr === '[DONE]') continue
      try {
        const parsed = JSON.parse(dataStr)
        const delta = parsed?.choices?.[0]?.delta?.content
        if (typeof delta === 'string' && delta.length > 0) {
          onDelta(delta)
        }
      } catch {
        // ignore partial JSON chunks
      }
    }
  }
}
