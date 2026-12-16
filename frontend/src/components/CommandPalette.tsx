import React, { useEffect, useState } from 'react'
import { motion, AnimatePresence } from 'framer-motion'
import { Search, ArrowRight } from 'lucide-react'
import { WorkspaceNode } from '../types'
import { sound } from '../services/sound'

interface CommandPaletteProps {
  open: boolean
  onClose: () => void
  nodes: WorkspaceNode[]
  onSelectNode: (id: string) => void
  onQuickAction: (action: string) => void
}

export const CommandPalette: React.FC<CommandPaletteProps> = ({
  open,
  onClose,
  nodes,
  onSelectNode,
  onQuickAction,
}) => {
  const [query, setQuery] = useState('')

  useEffect(() => {
    if (open) setQuery('')
  }, [open])

  const actions = [
    { id: 'act:weekly', label: 'Открыть «Итоги недели»', hint: 'Review' },
    { id: 'act:add-browser', label: 'Добавить узел: Тёмный браузер', hint: 'Node' },
    { id: 'act:add-vault', label: 'Добавить узел: Буфер и Сниппеты', hint: 'Node' },
    { id: 'act:add-ai', label: 'Добавить узел: AI Workspace', hint: 'Node' },
    { id: 'act:open-music-mix', label: 'Открыть TikTok Studio (Lyrics · Quiz · Music Mix)', hint: 'Studio' },
    { id: 'act:add-markets', label: 'Добавить узел: Курсы и Крипта', hint: 'Node' },
    { id: 'act:add-launcher', label: 'Добавить узел: Запуск сцен ПК', hint: 'Node' },
    { id: 'act:add-note', label: 'Добавить узел: Заметка / Чеклист', hint: 'Node' },
    { id: 'act:tidy-tree', label: 'Причесать паутину (4-сторонний Tree Layout)', hint: 'Layout' },
    { id: 'act:ascii-money', label: 'Сменить фон: Капитал / Бабки', hint: 'Theme' },
    { id: 'act:customize', label: 'Открыть меню «Кастомизация»', hint: 'Style' },
    { id: 'act:warmer', label: 'TikTok Warmer: Старт / Стоп', hint: 'Warmer' },
    { id: 'act:settings', label: 'Открыть Настройки (AI / Телеметрия)', hint: 'Config' },
  ]

  const filteredNodes = nodes.filter((n) =>
    n.title.toLowerCase().includes(query.toLowerCase()),
  )
  const filteredActions = actions.filter((a) =>
    a.label.toLowerCase().includes(query.toLowerCase()),
  )

  return (
    <AnimatePresence>
      {open && (
        <motion.div
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          onClick={onClose}
          className="fixed inset-0 z-50 bg-black/65 backdrop-blur-md flex items-start justify-center pt-[16vh]"
        >
          <motion.div
            initial={{ opacity: 0, scale: 0.96, y: -8 }}
            animate={{ opacity: 1, scale: 1, y: 0 }}
            exit={{ opacity: 0, scale: 0.96, y: -8 }}
            transition={{ type: 'spring', stiffness: 420, damping: 32 }}
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-lg rounded-xl bg-[#111114] border border-white/[0.12] overflow-hidden shadow-2xl"
          >
            <div className="flex items-center gap-2.5 px-3.5 py-3 border-b border-white/[0.08]">
              <Search className="w-4 h-4 text-zinc-500" />
              <input
                autoFocus
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder="Поиск узлов и команд..."
                className="flex-1 bg-transparent text-sm text-zinc-100 placeholder:text-zinc-600 focus:outline-none"
              />
              <span className="font-mono-num text-[10px] text-zinc-500 border border-white/10 rounded px-1.5 py-0.5">
                ESC
              </span>
            </div>

            <div className="max-h-72 overflow-y-auto p-1.5 space-y-1">
              {filteredNodes.map((n) => (
                <button
                  key={n.id}
                  type="button"
                  onClick={() => {
                    sound.playClick()
                    onSelectNode(n.id)
                    onClose()
                  }}
                  className="w-full flex items-center justify-between px-3 py-2 rounded-lg text-xs text-zinc-200 hover:bg-[#18181B] transition-colors"
                >
                  <span>{n.title}</span>
                  <span className="font-mono-num text-[10px] text-zinc-500">{n.kind}</span>
                </button>
              ))}

              {filteredActions.map((a) => (
                <button
                  key={a.id}
                  type="button"
                  onClick={() => {
                    sound.playClick()
                    onQuickAction(a.id)
                    onClose()
                  }}
                  className="w-full flex items-center justify-between px-3 py-2 rounded-lg text-xs text-zinc-300 hover:bg-[#18181B] transition-colors"
                >
                  <span className="inline-flex items-center gap-2">
                    <ArrowRight className="w-3 h-3 text-zinc-500" />
                    {a.label}
                  </span>
                  <span className="font-mono-num text-[10px] text-zinc-500">{a.hint}</span>
                </button>
              ))}
            </div>
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>
  )
}
