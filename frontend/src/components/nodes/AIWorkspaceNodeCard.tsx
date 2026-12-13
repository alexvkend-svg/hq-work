import React, { useEffect, useState } from 'react'
import { motion } from 'framer-motion'
import { GitBranch, KeyRound, Plus, Plug, Send, Sparkles, Trash2 } from 'lucide-react'
import { AIMessage, AIModelPreset, RadarOrder, WorkspaceNode } from '../../types'
import { apiRequest } from '../../services/api'
import { sound } from '../../services/sound'
import { MorphButton } from '../MorphButton'

interface AIWorkspaceNodeCardProps {
  node: WorkspaceNode
  linkedRadarOrder?: RadarOrder | null
  onChange: (updated: WorkspaceNode) => void
  onBranchReply: (parentNode: WorkspaceNode, replyText: string) => void
  onDelete: (id: string) => void
}

const MODELS: { id: AIModelPreset; label: string; provider: string }[] = [
  { id: 'gemini', label: 'Gemini', provider: 'gemini' },
  { id: 'gpt4o', label: 'GPT-4o', provider: 'openai' },
  { id: 'deepseek', label: 'DeepSeek', provider: 'deepseek' },
  { id: 'claude', label: 'Claude', provider: 'anthropic' },
]

function renderFormattedContent(text: string): React.ReactNode {
  const parts = text.split(/(```[\s\S]*?```)/g)
  return parts.map((part, i) => {
    if (part.startsWith('```') && part.endsWith('```')) {
      const code = part.slice(3, -3).replace(/^[a-zA-Z0-9_-]+\n/, '')
      return (
        <pre
          key={i}
          className="my-1.5 p-2 rounded-lg bg-[#09090B] border border-white/10 font-mono-num text-[10px] text-zinc-200 overflow-x-auto"
        >
          <code>{code}</code>
        </pre>
      )
    }
    return (
      <span key={i} className="whitespace-pre-wrap">
        {part}
      </span>
    )
  })
}

export const AIWorkspaceNodeCard: React.FC<AIWorkspaceNodeCardProps> = ({
  node,
  linkedRadarOrder,
  onChange,
  onBranchReply,
  onDelete,
}) => {
  const [tab, setTab] = useState<'chat' | 'keys' | 'mcp'>('chat')
  const [input, setInput] = useState('')
  const [busy, setBusy] = useState(false)
  const [err, setErr] = useState('')
  const [lastProvider, setLastProvider] = useState('')
  const [useOwnKeys, setUseOwnKeys] = useState(false)

  const [keysMap, setKeysMap] = useState<Record<string, { apiKey?: string; model?: string; endpoint?: string }>>({})
  const [mcpServers, setMcpServers] = useState<any[]>([])
  const [mcpName, setMcpName] = useState('')
  const [mcpCmd, setMcpCmd] = useState('')
  const [mcpTransport, setMcpTransport] = useState<'stdio' | 'sse'>('stdio')

  const preset: AIModelPreset = node.aiModelPreset || 'gemini'
  const activeOrder = node.linkedOrder || linkedRadarOrder || null
  const messages = node.aiMessages || []

  useEffect(() => {
    if (tab === 'keys') {
      apiRequest<{ keys: Record<string, any> }>('/api/ai/keys')
        .then((r) => setKeysMap(r.keys || {}))
        .catch(() => {})
    } else if (tab === 'mcp') {
      apiRequest<{ servers: any[] }>('/api/ai/mcp')
        .then((r) => setMcpServers(r.servers || []))
        .catch(() => {})
    }
  }, [tab])

  const sendPrompt = async (promptText: string, systemPrompt?: string) => {
    const clean = promptText.trim()
    if (!clean || busy) return
    setErr('')
    setBusy(true)
    sound.play('aiSend')

    const userMsg: AIMessage = { id: `u-${Date.now()}`, role: 'user', content: clean }
    const nextMsgs = [...messages, userMsg]
    const assistantId = `a-${Date.now()}`
    onChange({ ...node, aiMessages: nextMsgs })
    setInput('')

    const chosenProv = useOwnKeys
      ? MODELS.find((m) => m.id === preset)?.provider || 'free'
      : 'free'

    try {
      const resp = await fetch('http://127.0.0.1:8765/api/ai/chat/stream', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          messages: nextMsgs.map((m) => ({ role: m.role, content: m.content })),
          model_preset: preset,
          provider: chosenProv,
          system_prompt: systemPrompt,
        }),
      })
      if (!resp.ok || !resp.body) {
        const res = await apiRequest<{ ok: boolean; reply: string; provider: string }>('/api/ai/chat', {
          method: 'POST',
          body: JSON.stringify({
            messages: nextMsgs.map((m) => ({ role: m.role, content: m.content })),
            model_preset: preset,
            provider: chosenProv,
            system_prompt: systemPrompt,
          }),
        })
        setLastProvider(res.provider || chosenProv)
        sound.play('aiReply')
        onChange({
          ...node,
          aiMessages: [...nextMsgs, { id: assistantId, role: 'assistant', content: res.reply }],
        })
        return
      }

      const reader = resp.body.getReader()
      const dec = new TextDecoder()
      let acc = ''
      let streamProv = chosenProv
      while (true) {
        const { done, value } = await reader.read()
        if (done) break
        const chunk = dec.decode(value, { stream: true })
        for (const line of chunk.split('\n')) {
          if (!line.startsWith('data: ')) continue
          try {
            const evt = JSON.parse(line.slice(6))
            if (evt.delta) {
              acc += evt.delta
              onChange({
                ...node,
                aiMessages: [...nextMsgs, { id: assistantId, role: 'assistant', content: acc }],
              })
            }
            if (evt.provider) streamProv = evt.provider
          } catch {
            // ignore
          }
        }
      }
      setLastProvider(streamProv)
      sound.play('aiReply')
    } catch (e: any) {
      sound.play('error')
      setErr(e.message || 'Ошибка AI')
    } finally {
      setBusy(false)
    }
  }

  const generateOrderProposal = async () => {
    if (!activeOrder) return
    const prompt = `Напиши короткий, живой отклик без воды и штампов на заказ:\nЗаголовок: ${activeOrder.title}\nБюджет: ${activeOrder.budget}\nИсточник: ${activeOrder.source}\nОписание: ${activeOrder.description || 'нет'}`
    await sendPrompt(
      prompt,
      'Ты опытный разработчик/фрилансер. Пиши кратко (4-6 предложений), по делу, уверенно, без клише вроде "Меня заинтересовал ваш проект".',
    )
  }

  return (
    <div
      className="flex flex-col gap-2 text-xs h-full min-h-0"
      onPointerDown={(e) => e.stopPropagation()}
      onWheel={(e) => e.stopPropagation()}
    >
      {/* Workspace Mode Tabs: Chat / API Keys / MCP */}
      <div className="grid grid-cols-3 gap-1 bg-[#09090B] p-1 rounded-lg border border-white/[0.07] shrink-0">
        {(
          [
            ['chat', 'Чат'],
            ['keys', 'API Ключи'],
            ['mcp', 'MCP'],
          ] as const
        ).map(([id, label]) => (
          <button
            key={id}
            type="button"
            onClick={() => {
              sound.playClick()
              setTab(id)
            }}
            className={`py-1 rounded text-[10px] font-mono-num ${
              tab === id ? 'bg-[#18181B] text-zinc-100 font-medium' : 'text-zinc-500 hover:text-zinc-300'
            }`}
          >
            {label}
          </button>
        ))}
      </div>

      {tab === 'chat' && (
        <>
          <div className="grid grid-cols-4 gap-1 bg-[#09090B] p-1 rounded-lg border border-white/[0.07] shrink-0">
            {MODELS.map((m) => {
              const active = preset === m.id
              return (
                <button
                  key={m.id}
                  type="button"
                  onClick={() => {
                    sound.playClick()
                    onChange({ ...node, aiModelPreset: m.id })
                  }}
                  className={`py-1 rounded text-[10px] font-mono-num transition-colors ${
                    active
                      ? 'bg-zinc-100 text-zinc-950 font-medium'
                      : 'text-zinc-500 hover:text-zinc-200 hover:bg-white/[0.04]'
                  }`}
                >
                  {m.label}
                </button>
              )
            })}
          </div>

          {activeOrder && (
            <div className="bg-[#09090B] border border-white/[0.1] rounded-lg p-2 space-y-2 shrink-0">
              <div className="flex items-start justify-between gap-2">
                <div className="min-w-0">
                  <div className="font-mono-num text-[9px] uppercase text-zinc-500">
                    СВЯЗЬ С РАДАРОМ · {activeOrder.source}
                  </div>
                  <div className="text-[11px] text-zinc-200 truncate font-medium">
                    {activeOrder.title}
                  </div>
                </div>
                <span className="font-mono-num text-[10px] text-zinc-400 shrink-0">
                  {activeOrder.budget}
                </span>
              </div>
              <MorphButton
                label="Сгенерировать отклик"
                icon={<Sparkles className="w-3 h-3" />}
                onAction={generateOrderProposal}
                className="w-full"
              />
            </div>
          )}

          <div
            onWheel={(e) => e.stopPropagation()}
            className="nowheel flex-1 min-h-[120px] bg-[#09090B] border border-white/[0.07] rounded-lg p-2.5 overflow-y-auto space-y-2"
          >
            {messages.length === 0 ? (
              <div className="text-[11px] text-zinc-600 text-center py-4">
                {useOwnKeys ? 'Свои API-ключи активны' : 'Без ключей или через свои API-ключи · Выбери модель'}
              </div>
            ) : (
              messages.map((m) => (
                <motion.div
                  key={m.id}
                  initial={{ opacity: 0, y: 6 }}
                  animate={{ opacity: 1, y: 0 }}
                  transition={{ type: 'spring', stiffness: 380, damping: 30, mass: 0.8 }}
                  className={`rounded-lg px-2.5 py-2 leading-relaxed ${
                    m.role === 'user'
                      ? 'bg-[#18181B] text-zinc-200 ml-5'
                      : 'bg-[#111114] border border-white/[0.07] text-zinc-300 mr-2'
                  }`}
                >
                  <div className="text-[11px]">{renderFormattedContent(m.content)}</div>
                  {m.role === 'assistant' && (
                    <div className="flex justify-end mt-1.5 pt-1 border-t border-white/[0.05]">
                      <motion.button
                        type="button"
                        whileHover={{ scale: 1.03 }}
                        whileTap={{ scale: 0.96 }}
                        onClick={() => {
                          sound.playExpand()
                          onBranchReply(node, m.content)
                        }}
                        className="inline-flex items-center gap-1 text-[9.5px] text-zinc-500 hover:text-zinc-200"
                      >
                        <GitBranch className="w-2.5 h-2.5" />
                        Ответвить
                      </motion.button>
                    </div>
                  )}
                </motion.div>
              ))
            )}
          </div>

          {err && <div className="text-[10px] text-rose-400/90 px-1 shrink-0">{err}</div>}

          <div className="flex items-center gap-1.5 shrink-0">
            <input
              value={input}
              onChange={(e) => setInput(e.target.value)}
              onKeyDown={(e) => e.key === 'Enter' && sendPrompt(input)}
              placeholder={`Спросить ${MODELS.find((m) => m.id === preset)?.label || 'AI'}...`}
              className="flex-1 bg-[#09090B] border border-white/10 rounded-lg px-2.5 py-1.5 text-[11px] text-zinc-200 placeholder:text-zinc-600 focus:outline-none focus:border-white/25"
            />
            <motion.button
              type="button"
              whileHover={{ scale: 1.04 }}
              whileTap={{ scale: 0.94 }}
              onClick={() => sendPrompt(input)}
              disabled={busy}
              className="p-2 rounded-lg bg-zinc-100 hover:bg-white text-zinc-950 disabled:opacity-40"
            >
              <Send className="w-3.5 h-3.5" />
            </motion.button>
          </div>
        </>
      )}

      {tab === 'keys' && (
        <div className="nowheel flex-1 min-h-[140px] overflow-y-auto space-y-2 pr-0.5">
          <label className="flex items-center justify-between bg-[#09090B] border border-white/[0.08] rounded-lg px-2.5 py-1.5 cursor-pointer">
            <span className="text-[10.5px] text-zinc-300">Использовать свои API-ключи (ai_keys.json)</span>
            <input
              type="checkbox"
              checked={useOwnKeys}
              onChange={(e) => {
                sound.play(e.target.checked ? 'toggleOn' : 'toggleOff')
                setUseOwnKeys(e.target.checked)
              }}
              className="accent-zinc-100"
            />
          </label>
          {(['openai', 'anthropic', 'gemini', 'openrouter', 'deepseek', 'custom'] as const).map((p) => (
            <div key={p} className="bg-[#09090B] border border-white/[0.07] rounded-lg p-2 space-y-1">
              <div className="font-mono-num text-[9.5px] uppercase text-zinc-400 flex items-center gap-1">
                <KeyRound className="w-2.5 h-2.5" /> {p}
              </div>
              {p === 'custom' && (
                <input
                  value={keysMap[p]?.endpoint || ''}
                  onChange={(e) =>
                    setKeysMap({ ...keysMap, [p]: { ...(keysMap[p] || {}), endpoint: e.target.value } })
                  }
                  placeholder="https://.../v1/chat/completions"
                  className="w-full bg-[#111114] border border-white/10 rounded px-2 py-1 font-mono-num text-[10px] text-zinc-200"
                />
              )}
              <input
                type="password"
                value={keysMap[p]?.apiKey || ''}
                onChange={(e) =>
                  setKeysMap({ ...keysMap, [p]: { ...(keysMap[p] || {}), apiKey: e.target.value } })
                }
                placeholder="API Key..."
                className="w-full bg-[#111114] border border-white/10 rounded px-2 py-1 font-mono-num text-[10px] text-zinc-200"
              />
            </div>
          ))}
          <button
            type="button"
            onClick={async () => {
              sound.playClick()
              await apiRequest('/api/ai/keys', {
                method: 'POST',
                body: JSON.stringify({ keys: keysMap }),
              })
              sound.playSuccess()
            }}
            className="w-full h-7 rounded-lg bg-zinc-100 hover:bg-white text-zinc-950 font-medium text-[11px]"
          >
            Сохранить ключи
          </button>
        </div>
      )}

      {tab === 'mcp' && (
        <div className="nowheel flex-1 min-h-[140px] overflow-y-auto space-y-2 pr-0.5">
          <div className="bg-[#09090B] border border-white/[0.08] rounded-lg p-2 space-y-1.5">
            <div className="flex gap-1">
              <input
                value={mcpName}
                onChange={(e) => setMcpName(e.target.value)}
                placeholder="Название MCP"
                className="flex-1 bg-[#111114] border border-white/10 rounded px-2 py-1 text-[10px] text-zinc-200"
              />
              <select
                value={mcpTransport}
                onChange={(e) => setMcpTransport(e.target.value as 'stdio' | 'sse')}
                className="bg-[#111114] border border-white/10 rounded px-1.5 py-1 text-[10px] text-zinc-300"
              >
                <option value="stdio">stdio</option>
                <option value="sse">SSE</option>
              </select>
            </div>
            <div className="flex gap-1">
              <input
                value={mcpCmd}
                onChange={(e) => setMcpCmd(e.target.value)}
                placeholder={mcpTransport === 'stdio' ? 'npx @modelcontextprotocol/...' : 'http://127.0.0.1:3000/sse'}
                className="flex-1 bg-[#111114] border border-white/10 rounded px-2 py-1 font-mono-num text-[10px] text-zinc-200"
              />
              <button
                type="button"
                onClick={async () => {
                  if (!mcpCmd.trim()) return
                  sound.playClick()
                  const parts = mcpCmd.trim().split(/\s+/)
                  const res = await apiRequest<{ servers: any[] }>('/api/ai/mcp', {
                    method: 'POST',
                    body: JSON.stringify({
                      name: mcpName || 'MCP',
                      transport: mcpTransport,
                      command: mcpTransport === 'stdio' ? parts[0] : '',
                      args: mcpTransport === 'stdio' ? parts.slice(1) : [],
                      url: mcpTransport === 'sse' ? mcpCmd.trim() : '',
                    }),
                  })
                  setMcpServers(res.servers || [])
                  setMcpName('')
                  setMcpCmd('')
                }}
                className="px-2 rounded bg-zinc-100 text-zinc-950 font-medium"
              >
                <Plus className="w-3 h-3" />
              </button>
            </div>
          </div>

          {mcpServers.map((s) => (
            <div key={s.id} className="bg-[#09090B] border border-white/[0.07] rounded-lg p-2 space-y-1">
              <div className="flex items-center justify-between">
                <span className="text-[10.5px] font-medium text-zinc-200 flex items-center gap-1">
                  <Plug className="w-3 h-3 text-zinc-400" /> {s.name} ({s.transport})
                </span>
                <div className="flex items-center gap-1">
                  <button
                    type="button"
                    onClick={async () => {
                      const res = await apiRequest<{ servers: any[] }>(`/api/ai/mcp/${s.id}/tools`, {
                        method: 'POST',
                      })
                      if (res.servers) setMcpServers(res.servers)
                    }}
                    className="px-1.5 py-0.5 rounded bg-[#18181B] border border-white/10 text-[9.5px] text-zinc-300"
                  >
                    Tools
                  </button>
                  <button
                    type="button"
                    onClick={async () => {
                      const res = await apiRequest<{ servers: any[] }>(`/api/ai/mcp/${s.id}`, {
                        method: 'DELETE',
                      })
                      setMcpServers(res.servers || [])
                    }}
                    className="text-zinc-500 hover:text-rose-400"
                  >
                    <Trash2 className="w-3 h-3" />
                  </button>
                </div>
              </div>
              {Array.isArray(s.tools) && s.tools.length > 0 && (
                <div className="font-mono-num text-[9px] text-zinc-500 truncate">
                  {s.tools.map((t: any) => t.name).join(', ')}
                </div>
              )}
            </div>
          ))}
        </div>
      )}

      <div className="flex items-center justify-between text-[9.5px] font-mono-num text-zinc-600 shrink-0">
        <span>{lastProvider ? `via ${lastProvider}` : 'Keyless / API / MCP'}</span>
        <button
          type="button"
          onClick={() => onDelete(node.id)}
          className="inline-flex items-center gap-1 text-zinc-600 hover:text-rose-400"
        >
          <Trash2 className="w-3 h-3" />
          Удалить
        </button>
      </div>
    </div>
  )
}
