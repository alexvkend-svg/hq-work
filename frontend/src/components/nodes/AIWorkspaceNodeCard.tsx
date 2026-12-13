import React, { useState } from 'react'
import { motion } from 'framer-motion'
import { GitBranch, Send, Sparkles, Trash2 } from 'lucide-react'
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

const MODELS: { id: AIModelPreset; label: string }[] = [
  { id: 'gemini', label: 'Gemini' },
  { id: 'gpt4o', label: 'GPT-4o' },
  { id: 'deepseek', label: 'DeepSeek' },
  { id: 'claude', label: 'Claude' },
]

export const AIWorkspaceNodeCard: React.FC<AIWorkspaceNodeCardProps> = ({
  node,
  linkedRadarOrder,
  onChange,
  onBranchReply,
  onDelete,
}) => {
  const [input, setInput] = useState('')
  const [busy, setBusy] = useState(false)
  const [err, setErr] = useState('')
  const [lastProvider, setLastProvider] = useState('')

  const preset: AIModelPreset = node.aiModelPreset || 'gemini'
  const activeOrder = node.linkedOrder || linkedRadarOrder || null
  const messages = node.aiMessages || []

  const sendPrompt = async (promptText: string, systemPrompt?: string) => {
    const clean = promptText.trim()
    if (!clean || busy) return
    setErr('')
    setBusy(true)
    sound.play('aiSend')

    const userMsg: AIMessage = { id: `u-${Date.now()}`, role: 'user', content: clean }
    const nextMsgs = [...messages, userMsg]
    onChange({ ...node, aiMessages: nextMsgs })
    setInput('')

    try {
      const res = await apiRequest<{ ok: boolean; reply: string; provider: string }>('/api/ai/chat', {
        method: 'POST',
        body: JSON.stringify({
          messages: nextMsgs.map((m) => ({ role: m.role, content: m.content })),
          model_preset: preset,
          provider: 'free',
          system_prompt: systemPrompt,
        }),
      })
      setLastProvider(res.provider || 'free')
      const aiMsg: AIMessage = {
        id: `a-${Date.now()}`,
        role: 'assistant',
        content: res.reply || 'Пустой ответ',
      }
      sound.play('aiReply')
      onChange({ ...node, aiMessages: [...nextMsgs, aiMsg] })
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
      className="flex flex-col gap-2.5 text-xs h-full min-h-0"
      onPointerDown={(e) => e.stopPropagation()}
      onWheel={(e) => e.stopPropagation()}
    >
      {/* Fixed Model Switcher (NO layoutId projection inside transformed canvas!) */}
      <div className="grid grid-cols-4 gap-1 bg-[#09090B] p-1 rounded-lg border border-white/[0.07] shrink-0">
        {MODELS.map((m) => {
          const active = preset === m.id
          return (
            <button
              key={m.id}
              type="button"
              onClick={() => onChange({ ...node, aiModelPreset: m.id })}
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

      {/* Linked Radar Order */}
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

      {/* Adaptive Scrollable Chat Messages */}
      <div
        onWheel={(e) => e.stopPropagation()}
        className="flex-1 min-h-[120px] bg-[#09090B] border border-white/[0.07] rounded-lg p-2.5 overflow-y-auto space-y-2"
      >
        {messages.length === 0 ? (
          <div className="text-[11px] text-zinc-600 text-center py-4">
            Работает без API-ключей · Выбери модель и задай вопрос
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
              <div className="whitespace-pre-wrap text-[11px]">{m.content}</div>
              {m.role === 'assistant' && (
                <div className="flex justify-end mt-1.5">
                  <button
                    type="button"
                    onClick={() => onBranchReply(node, m.content)}
                    className="inline-flex items-center gap-1 text-[10px] text-zinc-500 hover:text-zinc-200"
                  >
                    <GitBranch className="w-3 h-3" />
                    Ответвить
                  </button>
                </div>
              )}
            </motion.div>
          ))
        )}
        {busy && <div className="text-[10px] font-mono-num text-zinc-500">Генерация ({preset})...</div>}
      </div>

      {err && (
        <div className="text-[10px] text-rose-400/90 bg-rose-500/10 border border-rose-500/20 rounded px-2 py-1 shrink-0">
          {err}
        </div>
      )}

      {/* Input */}
      <div className="flex items-center gap-1.5 shrink-0">
        <input
          value={input}
          onChange={(e) => setInput(e.target.value)}
          onKeyDown={(e) => e.key === 'Enter' && sendPrompt(input)}
          placeholder={`Спросить ${preset.toUpperCase()}...`}
          className="flex-1 bg-[#09090B] border border-white/10 rounded-lg px-2.5 py-1.5 text-xs text-zinc-200 placeholder:text-zinc-600 focus:outline-none focus:border-white/25"
        />
        <button
          type="button"
          disabled={busy || !input.trim()}
          onClick={() => sendPrompt(input)}
          className="h-8 w-8 rounded-lg bg-zinc-100 hover:bg-white text-zinc-950 flex items-center justify-center disabled:opacity-40"
        >
          <Send className="w-3.5 h-3.5" />
        </button>
      </div>

      <div className="flex items-center justify-between shrink-0">
        <span className="font-mono-num text-[9.5px] text-zinc-600">
          {lastProvider ? `via ${lastProvider}` : 'Keyless Free Mode'}
        </span>
        <button
          type="button"
          onClick={() => onDelete(node.id)}
          className="inline-flex items-center gap-1 text-[10px] text-zinc-600 hover:text-rose-400"
        >
          <Trash2 className="w-3 h-3" />
          Удалить
        </button>
      </div>
    </div>
  )
}
