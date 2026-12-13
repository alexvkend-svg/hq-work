import React, { useState } from 'react'
import { motion } from 'framer-motion'
import {
  Network,
  Plus,
  Film,
  CalendarRange,
  StickyNote,
  Settings,
} from 'lucide-react'
import { sound } from '../services/sound'

export type SidebarAction = 'canvas' | 'add' | 'lyric' | 'weekly' | 'notes' | 'settings'

interface GlassySidebarProps {
  activeItem: SidebarAction
  onSelect: (action: SidebarAction) => void
  hasWeeklyBadge?: boolean
  expanded?: boolean
}

const ITEMS: { id: SidebarAction; label: string; icon: React.ReactNode }[] = [
  { id: 'canvas', label: 'Холст', icon: <Network className="w-4 h-4 shrink-0" /> },
  { id: 'add', label: 'Добавить узел', icon: <Plus className="w-4 h-4 shrink-0" /> },
  { id: 'lyric', label: 'iOS Lyric Studio', icon: <Film className="w-4 h-4 shrink-0" /> },
  { id: 'weekly', label: 'Итоги недели', icon: <CalendarRange className="w-4 h-4 shrink-0" /> },
  { id: 'notes', label: 'Буфер / Заметки', icon: <StickyNote className="w-4 h-4 shrink-0" /> },
  { id: 'settings', label: 'Настройки', icon: <Settings className="w-4 h-4 shrink-0" /> },
]

export const GlassySidebar: React.FC<GlassySidebarProps> = ({
  activeItem,
  onSelect,
  hasWeeklyBadge = false,
  expanded: controlledExpanded,
}) => {
  const [internalExpanded, setInternalExpanded] = useState(false)
  const expanded = controlledExpanded ?? internalExpanded

  return (
    <motion.aside
      data-snow-surface
      onMouseEnter={() => {
        if (controlledExpanded === undefined) setInternalExpanded(true)
      }}
      onMouseLeave={() => {
        if (controlledExpanded === undefined) setInternalExpanded(false)
      }}
      animate={{ width: expanded ? 196 : 52 }}
      transition={{ type: 'spring', stiffness: 380, damping: 30, mass: 0.8 }}
      className="relative shrink-0 rounded-2xl border border-white/[0.12] bg-[#111114]/75 backdrop-blur-2xl shadow-[0_16px_48px_rgba(0,0,0,0.55),inset_0_1px_0_rgba(255,255,255,0.14)] p-1.5 overflow-hidden select-none"
    >
      <div className="flex flex-col gap-1">
        {ITEMS.map((item) => {
          const isActive = activeItem === item.id
          return (
            <button
              key={item.id}
              type="button"
              data-testid={`sidebar-${item.id}`}
              onClick={() => {
                sound.playClick()
                onSelect(item.id)
              }}
              className={`relative h-9 rounded-xl flex items-center gap-3 px-2.5 text-xs transition-colors ${
                isActive ? 'text-white' : 'text-zinc-400 hover:text-zinc-200'
              }`}
            >
              {isActive && (
                <motion.div
                  layoutId="glassy-sidebar-active"
                  transition={{ type: 'spring', stiffness: 380, damping: 30, mass: 0.8 }}
                  className="absolute inset-0 rounded-xl bg-white/[0.1] border border-white/[0.12] shadow-[inset_0_1px_0_rgba(255,255,255,0.16)]"
                />
              )}
              <span className="relative z-10 flex items-center justify-center">
                {item.icon}
                {item.id === 'weekly' && hasWeeklyBadge && (
                  <span className="absolute -top-0.5 -right-0.5 w-1.5 h-1.5 rounded-full bg-zinc-100" />
                )}
              </span>
              <motion.span
                animate={{ opacity: expanded ? 1 : 0 }}
                transition={{ duration: 0.14 }}
                className="relative z-10 whitespace-nowrap font-medium tracking-tight"
              >
                {item.label}
              </motion.span>
            </button>
          )
        })}
      </div>
    </motion.aside>
  )
}
