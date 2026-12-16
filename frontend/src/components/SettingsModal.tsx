import React, { useEffect, useState } from 'react'
import { motion, AnimatePresence } from 'framer-motion'
import { X, Save, RefreshCw, UploadCloud, Keyboard, RotateCcw } from 'lucide-react'
import { AIConfig } from '../types'
import { apiRequest } from '../services/api'
import { getLocalAiUrl, LOCAL_AI_DEFAULT_URL, setLocalAiUrl } from '../services/localAi'
import {
  DEFAULT_PALETTE_KEYBIND,
  DEFAULT_TIDY_KEYBIND,
  formatRecordedKeybind,
  getPaletteKeybind,
  getTidyKeybind,
  KEYBINDS_CHANGED_EVENT,
  setPaletteKeybindStorage,
  setTidyKeybindStorage,
} from '../services/keybinds'
import { MorphButton } from './MorphButton'

interface SettingsModalProps {
  open: boolean
  onClose: () => void
  onSavedToast: (msg: string) => void
}

export const SettingsModal: React.FC<SettingsModalProps> = ({ open, onClose, onSavedToast }) => {
  const [aiCfg, setAiCfg] = useState<AIConfig>({
    provider: 'free',
    api_key: '',
    model: 'gemini',
    ollama_url: 'http://127.0.0.1:11434',
  })
  const [workApps, setWorkApps] = useState('')
  const [distApps, setDistApps] = useState('')
  const [afkSec, setAfkSec] = useState(180)
  const [localAiUrlInput, setLocalAiUrlInput] = useState(() => getLocalAiUrl())
  const [gitBusy, setGitBusy] = useState<'check' | 'push' | null>(null)
  const [gitMsg, setGitMsg] = useState('')
  const [paletteBind, setPaletteBind] = useState(() => getPaletteKeybind())
  const [tidyBind, setTidyBind] = useState(() => getTidyKeybind())
  const [recordingTarget, setRecordingTarget] = useState<'palette' | 'tidy' | null>(null)

  useEffect(() => {
    const sync = () => {
      setPaletteBind(getPaletteKeybind())
      setTidyBind(getTidyKeybind())
    }
    window.addEventListener(KEYBINDS_CHANGED_EVENT, sync)
    return () => window.removeEventListener(KEYBINDS_CHANGED_EVENT, sync)
  }, [])

  useEffect(() => {
    if (!open || !recordingTarget) return
    const onCaptureKey = (e: KeyboardEvent) => {
      e.preventDefault()
      e.stopPropagation()
      if (e.key === 'Escape') {
        setRecordingTarget(null)
        return
      }
      const { bind, error } = formatRecordedKeybind(e)
      if (error) {
        onSavedToast(error)
        return
      }
      if (!bind) return
      if (recordingTarget === 'palette') {
        setPaletteBind(setPaletteKeybindStorage(bind))
        onSavedToast(`Бинд окна команд: ${bind}`)
      } else {
        setTidyBind(setTidyKeybindStorage(bind))
        onSavedToast(`Бинд «Причесать паутину»: ${bind}`)
      }
      setRecordingTarget(null)
    }
    window.addEventListener('keydown', onCaptureKey, true)
    return () => window.removeEventListener('keydown', onCaptureKey, true)
  }, [open, recordingTarget, onSavedToast])

  useEffect(() => {
    if (!open) return
    setLocalAiUrlInput(getLocalAiUrl())
    apiRequest<AIConfig>('/api/ai/config')
      .then((c) => setAiCfg(c))
      .catch(() => {})
    apiRequest<{ config: { work_apps: string[]; distraction_apps: string[]; afk_threshold_sec: number } }>('/api/tracker/state')
      .then((s) => {
        setWorkApps(s.config.work_apps.join(', '))
        setDistApps(s.config.distraction_apps.join(', '))
        setAfkSec(s.config.afk_threshold_sec)
      })
      .catch(() => {})
  }, [open])

  const saveAll = async () => {
    setLocalAiUrl(localAiUrlInput)
    await apiRequest('/api/ai/config', {
      method: 'POST',
      body: JSON.stringify(aiCfg),
    })
    await apiRequest('/api/tracker/config', {
      method: 'POST',
      body: JSON.stringify({
        work_apps: workApps.split(',').map((s) => s.trim()).filter(Boolean),
        distraction_apps: distApps.split(',').map((s) => s.trim()).filter(Boolean),
        afk_threshold_sec: Number(afkSec) || 180,
      }),
    })
    onSavedToast('Настройки сохранены')
  }

  return (
    <AnimatePresence>
      {open && (
        <motion.div
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          onClick={onClose}
          className="fixed inset-0 z-50 bg-black/70 backdrop-blur-xl flex items-center justify-center p-6"
        >
          <motion.div
            initial={{ opacity: 0, scale: 0.96, y: 10 }}
            animate={{ opacity: 1, scale: 1, y: 0 }}
            exit={{ opacity: 0, scale: 0.96, y: 10 }}
            transition={{ type: 'spring', stiffness: 380, damping: 30 }}
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-lg rounded-2xl bg-[#111114] border border-white/[0.1] overflow-hidden shadow-2xl"
          >
            <div className="px-5 py-4 border-b border-white/[0.08] flex items-center justify-between">
              <div>
                <div className="font-mono-num text-[10px] uppercase tracking-wider text-zinc-500">
                  SYSTEM CONFIGURATION
                </div>
                <h2 className="text-sm font-semibold text-zinc-100">Настройки OBHOD Space</h2>
              </div>
              <button
                type="button"
                onClick={onClose}
                className="w-7 h-7 rounded-lg bg-[#18181B] border border-white/10 flex items-center justify-center text-zinc-400 hover:text-zinc-100"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            </div>

            <div className="p-5 space-y-5 text-xs">
              <div className="space-y-2.5">
                <div className="font-mono-num text-[10px] uppercase tracking-wider text-zinc-500">
                  AI Workspace (По умолчанию бесплатно без ключей: Pollinations + g4f)
                </div>
                <div className="grid grid-cols-5 gap-1">
                  {(['free', 'openrouter', 'gemini', 'openai', 'ollama'] as const).map((p) => (
                    <button
                      key={p}
                      type="button"
                      onClick={() => setAiCfg({ ...aiCfg, provider: p })}
                      className={`py-1.5 rounded-lg border font-mono-num text-[10px] uppercase ${
                        aiCfg.provider === p
                          ? 'bg-zinc-100 text-zinc-950 border-white/20 font-medium'
                          : 'bg-[#09090B] text-zinc-400 border-white/10 hover:border-white/20'
                      }`}
                    >
                      {p}
                    </button>
                  ))}
                </div>

                {aiCfg.provider === 'free' ? (
                  <div className="text-[11px] text-zinc-400 bg-[#09090B] border border-white/[0.07] rounded-lg px-3 py-2">
                    Ключ не требуется. Gemini, GPT-4o, DeepSeek и Claude работают напрямую через Pollinations AI + g4f fallback.
                  </div>
                ) : aiCfg.provider === 'ollama' ? (
                  <div>
                    <label className="block text-[10px] text-zinc-500 mb-1">Ollama URL</label>
                    <input
                      value={aiCfg.ollama_url}
                      onChange={(e) => setAiCfg({ ...aiCfg, ollama_url: e.target.value })}
                      className="w-full bg-[#09090B] border border-white/10 rounded-lg px-2.5 py-1.5 font-mono-num text-xs text-zinc-200 focus:outline-none"
                    />
                  </div>
                ) : (
                  <div>
                    <label className="block text-[10px] text-zinc-500 mb-1">API Key (опционально)</label>
                    <input
                      type="password"
                      value={aiCfg.api_key}
                      onChange={(e) => setAiCfg({ ...aiCfg, api_key: e.target.value })}
                      placeholder="sk-... (оставь пустым для бесплатного режима)"
                      className="w-full bg-[#09090B] border border-white/10 rounded-lg px-2.5 py-1.5 font-mono-num text-xs text-zinc-200 focus:outline-none"
                    />
                  </div>
                )}

                <div className="pt-1">
                  <label className="block text-[10px] text-zinc-500 mb-1">Локальный ИИ (URL)</label>
                  <input
                    value={localAiUrlInput}
                    onChange={(e) => setLocalAiUrlInput(e.target.value)}
                    onBlur={() => setLocalAiUrl(localAiUrlInput)}
                    placeholder={LOCAL_AI_DEFAULT_URL}
                    className="w-full bg-[#09090B] border border-white/10 rounded-lg px-2.5 py-1.5 font-mono-num text-xs text-zinc-200 focus:outline-none focus:border-white/25"
                  />
                </div>
              </div>

              <div className="space-y-2.5 pt-4 border-t border-white/[0.08]">
                <div className="font-mono-num text-[10px] uppercase tracking-wider text-zinc-500">
                  Тихая фоновая телеметрия (для Итогов недели)
                </div>
                <div>
                  <label className="block text-[10px] text-zinc-500 mb-1">Рабочие программы</label>
                  <input
                    value={workApps}
                    onChange={(e) => setWorkApps(e.target.value)}
                    className="w-full bg-[#09090B] border border-white/10 rounded-lg px-2.5 py-1.5 text-xs text-zinc-200"
                  />
                </div>
                <div>
                  <label className="block text-[10px] text-zinc-500 mb-1">Отвлекающие программы / сайты</label>
                  <input
                    value={distApps}
                    onChange={(e) => setDistApps(e.target.value)}
                    className="w-full bg-[#09090B] border border-white/10 rounded-lg px-2.5 py-1.5 text-xs text-zinc-200"
                  />
                </div>
                <div className="flex items-center justify-between">
                  <span className="text-[11px] text-zinc-400">AFK порог (секунд):</span>
                  <input
                    type="number"
                    value={afkSec}
                    onChange={(e) => setAfkSec(Number(e.target.value))}
                    className="w-20 bg-[#09090B] border border-white/10 rounded-lg px-2 py-1 font-mono-num text-xs text-zinc-200"
                  />
                </div>
              </div>

              <div className="space-y-2 pt-4 border-t border-white/[0.08]">
                <div className="font-mono-num text-[10px] uppercase tracking-wider text-zinc-500 inline-flex items-center gap-1.5">
                  <Keyboard className="w-3 h-3" />
                  <span>Горячие клавиши</span>
                </div>
                <div className="flex items-center justify-between gap-2">
                  <span className="text-[11px] text-zinc-300">Открыть окно команд</span>
                  <div className="flex items-center gap-1">
                    <button
                      type="button"
                      onClick={() => setRecordingTarget((t) => (t === 'palette' ? null : 'palette'))}
                      className={`px-2.5 py-1 rounded-lg font-mono-num text-[10.5px] border transition-colors ${
                        recordingTarget === 'palette'
                          ? 'bg-zinc-100 text-zinc-950 border-white/30 font-medium'
                          : 'bg-[#09090B] text-zinc-200 border-white/10 hover:border-white/25'
                      }`}
                    >
                      {recordingTarget === 'palette' ? 'Нажмите клавишу...' : paletteBind}
                    </button>
                    <button
                      type="button"
                      title={`Сбросить на ${DEFAULT_PALETTE_KEYBIND}`}
                      onClick={() => {
                        setRecordingTarget(null)
                        setPaletteBind(setPaletteKeybindStorage(DEFAULT_PALETTE_KEYBIND))
                        onSavedToast(`Бинд окна команд сброшен на ${DEFAULT_PALETTE_KEYBIND}`)
                      }}
                      className="p-1.5 rounded-lg bg-[#09090B] hover:bg-[#18181B] border border-white/10 text-zinc-400 hover:text-zinc-100"
                    >
                      <RotateCcw className="w-3 h-3" />
                    </button>
                  </div>
                </div>
                <div className="flex items-center justify-between gap-2">
                  <span className="text-[11px] text-zinc-300">Причесать паутину</span>
                  <div className="flex items-center gap-1">
                    <button
                      type="button"
                      onClick={() => setRecordingTarget((t) => (t === 'tidy' ? null : 'tidy'))}
                      className={`px-2.5 py-1 rounded-lg font-mono-num text-[10.5px] border transition-colors ${
                        recordingTarget === 'tidy'
                          ? 'bg-zinc-100 text-zinc-950 border-white/30 font-medium'
                          : 'bg-[#09090B] text-zinc-200 border-white/10 hover:border-white/25'
                      }`}
                    >
                      {recordingTarget === 'tidy' ? 'Нажмите клавишу...' : tidyBind}
                    </button>
                    <button
                      type="button"
                      title={`Сбросить на ${DEFAULT_TIDY_KEYBIND}`}
                      onClick={() => {
                        setRecordingTarget(null)
                        setTidyBind(setTidyKeybindStorage(DEFAULT_TIDY_KEYBIND))
                        onSavedToast(`Бинд «Причесать паутину» сброшен на ${DEFAULT_TIDY_KEYBIND}`)
                      }}
                      className="p-1.5 rounded-lg bg-[#09090B] hover:bg-[#18181B] border border-white/10 text-zinc-400 hover:text-zinc-100"
                    >
                      <RotateCcw className="w-3 h-3" />
                    </button>
                  </div>
                </div>
              </div>

              <div className="space-y-2.5 pt-4 border-t border-white/[0.08]">
                <div className="font-mono-num text-[10px] uppercase tracking-wider text-zinc-500">
                  Синхронизация и обновления (GitHub · main)
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    disabled={gitBusy !== null}
                    onClick={async () => {
                      if (!window.hqElectron?.checkUpdates) {
                        setGitMsg('Доступно только в десктопном окне Electron')
                        return
                      }
                      setGitBusy('check')
                      setGitMsg('')
                      try {
                        const res = await window.hqElectron.checkUpdates()
                        if (!res.ok) setGitMsg(res.error || 'Ошибка проверки')
                        else if (res.available) setGitMsg(`Найдено обновлений: ${res.count}`)
                        else setGitMsg('Установлена последняя версия')
                      } finally {
                        setGitBusy(null)
                      }
                    }}
                    className="h-8 px-3 rounded-lg bg-[#09090B] hover:bg-[#18181B] border border-white/10 text-[11px] text-zinc-200 inline-flex items-center gap-1.5 disabled:opacity-50"
                  >
                    <RefreshCw className={`w-3.5 h-3.5 ${gitBusy === 'check' ? 'animate-spin' : ''}`} />
                    <span>Проверить обновления</span>
                  </button>

                  <button
                    type="button"
                    disabled={gitBusy !== null}
                    onClick={async () => {
                      if (!window.hqElectron?.pushUpdate) {
                        setGitMsg('Доступно только в десктопном окне Electron')
                        return
                      }
                      setGitBusy('push')
                      setGitMsg('')
                      try {
                        const res = await window.hqElectron.pushUpdate()
                        if (res.ok) {
                          setGitMsg(res.message || 'Отправлено на GitHub')
                          onSavedToast('Обновление отправлено на GitHub')
                        } else {
                          setGitMsg(res.error || 'Не удалось отправить')
                        }
                      } finally {
                        setGitBusy(null)
                      }
                    }}
                    className="h-8 px-3 rounded-lg bg-[#09090B] hover:bg-[#18181B] border border-white/10 text-[11px] text-zinc-200 inline-flex items-center gap-1.5 disabled:opacity-50"
                  >
                    <UploadCloud className="w-3.5 h-3.5" />
                    <span>{gitBusy === 'push' ? 'Отправка...' : 'Отправить мою обнову'}</span>
                  </button>
                </div>
                {gitMsg && (
                  <div className="font-mono-num text-[10.5px] text-zinc-400">{gitMsg}</div>
                )}
              </div>

              <div className="flex justify-end pt-2">
                <MorphButton
                  label="Сохранить"
                  icon={<Save className="w-3.5 h-3.5" />}
                  onAction={saveAll}
                />
              </div>
            </div>
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>
  )
}
