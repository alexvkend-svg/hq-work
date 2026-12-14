import React, { useEffect, useRef, useState } from 'react'
import { motion } from 'framer-motion'
import { Send, Settings2, Square, Trash2, Zap } from 'lucide-react'
import { AIMessage, WorkspaceNode } from '../../types'
import { sound } from '../../services/sound'
import {
  getLocalAiFastReply,
  getLocalAiSystemPrompt,
  getLocalAiUrl,
  setLocalAiFastReply,
  setLocalAiSystemPrompt,
  streamLocalAiChat,
} from '../../services/localAi'

interface LocalAINodeCardProps {
  node: WorkspaceNode
  modelId: string
  modelName: string
  onChange: (updated: WorkspaceNode) => void
}

function renderFormattedContent(text: string): React.ReactNode {
  const parts = text.split(/(```[\s\S]*?```)/g)
  return parts.map((part, i) => {
    if (part.startsWith('```') && part.endsWith('```')) {
      const code = part.slice(3, -3).replace(/^[a-zA-Z0-9_-]+\n/, '')
      return (
        <pre
          key={i}
          className="my-1.5 p-2 rounded-lg bg-[#09090B]/90 border border-white/10 font-mono-num text-[10px] text-zinc-200 overflow-x-auto"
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

export const LocalAINodeCard: React.FC<LocalAINodeCardProps> = ({
  node,
  modelId,
  modelName,
  onChange,
}) => {
  const [input, setInput] = useState('')
  const [busy, setBusy] = useState(false)
  const [err, setErr] = useState('')
  const [settingsOpen, setSettingsOpen] = useState(false)
  const [fastReply, setFastReply] = useState<boolean>(() => getLocalAiFastReply())
  const [systemPrompt, setSystemPrompt] = useState<string>(() => getLocalAiSystemPrompt())

  const abortRef = useRef<AbortController | null>(null)
  const scrollRef = useRef<HTMLDivElement | null>(null)
  const messages = node.aiMessages || []

  useEffect(() => {
    if (scrollRef.current) {
      scrollRef.current.scrollTop = scrollRef.current.scrollHeight
    }
  }, [messages.length, messages[messages.length - 1]?.content])

  useEffect(() => {
    return () => {
      abortRef.current?.abort()
    }
  }, [])

  const toggleFastReply = () => {
    sound.playClick()
    const next = !fastReply
    setFastReply(next)
    setLocalAiFastReply(next)
  }

  const handleSystemPromptChange = (val: string) => {
    setSystemPrompt(val)
    setLocalAiSystemPrompt(val)
  }

  const clearChat = () => {
    if (busy) {
      abortRef.current?.abort()
      setBusy(false)
    }
    sound.playClick()
    setErr('')
    onChange({ ...node, aiMessages: [] })
  }

  const stopStreaming = () => {
    abortRef.current?.abort()
    abortRef.current = null
    setBusy(false)
  }

  const sendPrompt = async (promptText: string) => {
    const clean = promptText.trim()
    if (!clean || busy) return

    setErr('')
    setBusy(true)
    sound.play('aiSend')

    const userMsg: AIMessage = { id: `lu-${Date.now()}`, role: 'user', content: clean }
    const nextMsgs = [...messages, userMsg]
    const assistantId = `la-${Date.now()}`
    onChange({ ...node, aiMessages: nextMsgs })
    setInput('')

    const ctrl = new AbortController()
    abortRef.current = ctrl
    let acc = ''

    try {
      await streamLocalAiChat({
        baseUrl: getLocalAiUrl(),
        modelId,
        messages: nextMsgs.map((m) => ({ role: m.role, content: m.content })),
        systemPrompt,
        fastReply,
        signal: ctrl.signal,
        onDelta: (delta) => {
          acc += delta
          onChange({
            ...node,
            aiMessages: [...nextMsgs, { id: assistantId, role: 'assistant', content: acc }],
          })
        },
      })
      sound.play('aiReply')
    } catch (e: any) {
      if (e?.name !== 'AbortError') {
        sound.play('error')
        setErr(e?.message ? `Ошибка подключения: ${e.message}` : 'Локальный сервер недоступен')
      }
    } finally {
      abortRef.current = null
      setBusy(false)
    }
  }

  return (
    <div
      className="flex flex-col gap-2 text-xs h-full min-h-0"
      onPointerDown={(e) => e.stopPropagation()}
      onWheel={(e) => e.stopPropagation()}
    >
      {/* Top Status & Controls Bar */}
      <div className="flex items-center justify-between gap-2 bg-[#09090B]/70 px-2.5 py-1.5 rounded-lg border border-white/[0.08] shrink-0">
        <div className="flex items-center gap-2 min-w-0">
          <span className="w-2 h-2 rounded-full bg-emerald-400 shadow-[0_0_8px_rgba(52,211,153,0.75)] shrink-0" />
          <span className="font-mono-num text-[10px] text-zinc-200 truncate" title={modelId || modelName}>
            {modelName || 'llama-server'}
          </span>
        </div>

        <div className="flex items-center gap-1 shrink-0">
          <button
            type="button"
            onClick={toggleFastReply}
            title="Добавляет /no_think в конец запроса для быстрого ответа без размышлений"
            className={`inline-flex items-center gap-1 px-2 py-1 rounded-md border text-[10px] font-mono-num transition-colors ${
              fastReply
                ? 'bg-emerald-500/15 border-emerald-500/35 text-emerald-300'
                : 'bg-[#111114] border-white/10 text-zinc-500 hover:text-zinc-300'
            }`}
          >
            <Zap className="w-2.5 h-2.5" />
            <span>Быстрый ответ</span>
          </button>

          <button
            type="button"
            onClick={() => {
              sound.playClick()
              setSettingsOpen((v) => !v)
            }}
            title="System Prompt"
            className={`p-1.5 rounded-md border transition-colors ${
              settingsOpen
                ? 'bg-zinc-100 text-zinc-950 border-white/20'
                : 'bg-[#111114] text-zinc-400 border-white/10 hover:text-zinc-200'
            }`}
          >
            <Settings2 className="w-3 h-3" />
          </button>

          <button
            type="button"
            onClick={clearChat}
            title="Очистить чат"
            className="p-1.5 rounded-md bg-[#111114] border border-white/10 text-zinc-400 hover:text-zinc-100 transition-colors"
          >
            <Trash2 className="w-3 h-3" />
          </button>
        </div>
      </div>

      {/* Collapsible System Prompt Settings */}
      {settingsOpen && (
        <div className="bg-[#09090B]/75 border border-white/[0.1] rounded-lg p-2.5 space-y-1.5 shrink-0">
          <div className="flex items-center justify-between">
            <span className="font-mono-num text-[9.5px] uppercase tracking-wider text-zinc-400">
              System Prompt
            </span>
            <span className="font-mono-num text-[9px] text-zinc-600">localStorage</span>
          </div>
          <textarea
            value={systemPrompt}
            onChange={(e) => handleSystemPromptChange(e.target.value)}
            rows={3}
            placeholder="Например: Отвечай кратко, структурированно и только по делу..."
            className="w-full bg-[#111114]/90 border border-white/10 rounded-md px-2 py-1.5 text-[11px] text-zinc-200 placeholder:text-zinc-600 focus:outline-none focus:border-white/25 resize-none"
          />
        </div>
      )}

      {/* Chat Messages Area */}
      <div
        ref={scrollRef}
        onWheel={(e) => e.stopPropagation()}
        className="nowheel flex-1 min-h-[120px] bg-[#09090B]/65 border border-white/[0.08] rounded-lg p-2.5 overflow-y-auto space-y-2"
      >
        {messages.length === 0 ? (
          <div className="text-[11px] text-zinc-500 text-center py-6 space-y-1">
            <div className="text-zinc-300 font-medium">Локальная модель подключена</div>
            <div className="font-mono-num text-[10px] text-zinc-600">
              POST /v1/chat/completions · stream: true
            </div>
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
                  ? 'bg-white/[0.08] border border-white/[0.08] text-zinc-100 ml-5'
                  : 'bg-[#111114]/80 border border-white/[0.07] text-zinc-300 mr-2'
              }`}
            >
              <div className="text-[11px]">{renderFormattedContent(m.content)}</div>
            </motion.div>
          ))
        )}
      </div>

      {err && <div className="text-[10px] text-rose-400/90 px-1 shrink-0">{err}</div>}

      {/* Input Bar */}
      <div className="flex items-center gap-1.5 shrink-0">
        <input
          value={input}
          onChange={(e) => setInput(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter' && !e.shiftKey) {
              e.preventDefault()
              sendPrompt(input)
            }
          }}
          placeholder="Написать локальной модели..."
          className="flex-1 bg-[#09090B]/80 border border-white/10 rounded-lg px-2.5 py-1.5 text-[11px] text-zinc-200 placeholder:text-zinc-600 focus:outline-none focus:border-white/25"
        />
        {busy ? (
          <motion.button
            type="button"
            whileHover={{ scale: 1.04 }}
            whileTap={{ scale: 0.94 }}
            onClick={stopStreaming}
            title="Остановить генерацию"
            className="p-2 rounded-lg bg-rose-500/20 border border-rose-500/40 hover:bg-rose-500/30 text-rose-200"
          >
            <Square className="w-3.5 h-3.5" />
          </motion.button>
        ) : (
          <motion.button
            type="button"
            whileHover={{ scale: 1.04 }}
            whileTap={{ scale: 0.94 }}
            onClick={() => sendPrompt(input)}
            disabled={!input.trim()}
            className="p-2 rounded-lg bg-zinc-100 hover:bg-white text-zinc-950 disabled:opacity-40"
          >
            <Send className="w-3.5 h-3.5" />
          </motion.button>
        )}
      </div>
    </div>
  )
}
