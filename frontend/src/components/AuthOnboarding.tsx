import React, { useEffect, useState } from 'react'
import { motion } from 'framer-motion'
import { Check, ShieldCheck } from 'lucide-react'
import { UserProfile, WorkspaceNode } from '../types'
import { apiRequest, checkBackendReady, waitForBackend } from '../services/api'
import { AsciiEdgeEffect } from './AsciiEdgeEffect'
import { MorphButton } from './MorphButton'

interface AuthOnboardingProps {
  onComplete: (user: UserProfile) => void
  initialError?: string
}

export const REGIONAL_RADAR_NODES: WorkspaceNode[] = [
  {
    id: 'radar-kz',
    parentId: 'branch-orders',
    kind: 'radar',
    title: 'Заказы • Казахстан',
    subtitle: 'KZ · Онлайн',
    countryFilter: 'KZ',
    x: 1095,
    y: 44,
    expanded: false,
  },
  {
    id: 'radar-ru',
    parentId: 'branch-orders',
    kind: 'radar',
    title: 'Заказы • Россия',
    subtitle: 'RU · Онлайн',
    countryFilter: 'RU',
    x: 1095,
    y: 130,
    expanded: false,
  },
  {
    id: 'radar-by',
    parentId: 'branch-orders',
    kind: 'radar',
    title: 'Заказы • Беларусь',
    subtitle: 'BY · Онлайн',
    countryFilter: 'BY',
    x: 1095,
    y: 216,
    expanded: false,
  },
  {
    id: 'radar-global',
    parentId: 'branch-orders',
    kind: 'radar',
    title: 'Заказы • Зарубеж',
    subtitle: 'Global · US / EU Remote',
    countryFilter: 'GLOBAL',
    x: 1095,
    y: 302,
    expanded: false,
  },
]

// Clean 3-branch structure around central HQ WORK core (NO System Monitor!)
export const buildDefaultNodes = (enabledModules: string[]): WorkspaceNode[] => {
  const nodes: WorkspaceNode[] = [
    {
      id: 'root',
      parentId: null,
      kind: 'root',
      title: 'OBHOD SPACE',
      subtitle: 'by OBHOD STUDIO',
      x: 520,
      y: 320,
      expanded: false,
    },
  ]

  // Branch 1: TikTok / Контент (Left side)
  if (enabledModules.includes('content')) {
    nodes.push(
      {
        id: 'branch-content',
        parentId: 'root',
        kind: 'branch',
        title: 'TikTok / Контент',
        subtitle: 'Warmer · Media · Studio',
        x: 220,
        y: 325,
        expanded: false,
      },
      {
        id: 'warmer',
        parentId: 'branch-content',
        kind: 'warmer',
        title: 'TikTok Warmer Pro',
        subtitle: 'Фоновый прогрев',
        x: -75,
        y: 196,
        expanded: false,
      },
      {
        id: 'media',
        parentId: 'branch-content',
        kind: 'media',
        title: 'Media Downloader',
        subtitle: 'TikTok No-WM · YT',
        x: -75,
        y: 282,
        expanded: false,
      },
      {
        id: 'lyric-studio',
        parentId: 'branch-content',
        kind: 'lyric',
        title: 'TikTok Studio',
        subtitle: 'Lyrics · AI Carousels · 60fps',
        x: -75,
        y: 368,
        expanded: false,
      },
      {
        id: 'music-mix',
        parentId: 'branch-content',
        kind: 'music-mix',
        title: 'Music Mix',
        subtitle: 'Переходы · 2 трека · EQ & FX',
        x: -75,
        y: 540,
        expanded: false,
      },
      {
        id: 'content-ideas',
        parentId: 'branch-content',
        kind: 'note',
        title: 'Идеи контента',
        subtitle: 'Заметки и треки',
        x: -75,
        y: 454,
        expanded: false,
        checklist: [{ id: '1', text: 'Сделать 3 ролика в TikTok Studio', done: false }],
      },
    )
  }

  // Branch 2: Заказы (Top-Right — 4 отдельных ветки по регионам)
  if (enabledModules.includes('orders')) {
    nodes.push(
      {
        id: 'branch-orders',
        parentId: 'root',
        kind: 'branch',
        title: 'Заказы',
        subtitle: 'KZ · RU · BY · Global',
        x: 830,
        y: 173,
        expanded: false,
      },
      ...REGIONAL_RADAR_NODES.map((n) => ({ ...n })),
    )
  }

  // Branch 3: Инструменты + AI Workspace (Bottom-Right, strictly below Orders + 48px)
  if (enabledModules.includes('tools')) {
    nodes.push(
      {
        id: 'branch-tools',
        parentId: 'root',
        kind: 'branch',
        title: 'Инструменты',
        subtitle: 'AI · Markets',
        x: 830,
        y: 479,
        expanded: false,
      },
      {
        id: 'ai-main',
        parentId: 'branch-tools',
        kind: 'ai',
        title: 'AI Workspace',
        subtitle: 'Gemini · GPT · DeepSeek · Claude',
        x: 1095,
        y: 436,
        expanded: false,
        aiModelPreset: 'gemini',
        aiMessages: [],
      },
      {
        id: 'markets',
        parentId: 'branch-tools',
        kind: 'markets',
        title: 'Markets & Converter',
        subtitle: 'Fiat · Crypto Live',
        x: 1095,
        y: 522,
        expanded: false,
      },
      {
        id: 'gifts-main',
        parentId: 'branch-tools',
        kind: 'gifts',
        title: 'TG NFT Подарки',
        subtitle: 'Рынок · Floor · Редкость',
        x: 1095,
        y: 608,
        expanded: false,
      },
    )
  }

  return nodes
}

export const AuthOnboarding: React.FC<AuthOnboardingProps> = ({ onComplete, initialError = '' }) => {
  const [mode, setMode] = useState<'login' | 'register'>('login')
  const [tgUsername, setTgUsername] = useState('')
  const [password, setPassword] = useState('')
  const [fullName, setFullName] = useState('')
  const [error, setError] = useState(initialError)
  const [infoMsg, setInfoMsg] = useState('')

  useEffect(() => {
    if (initialError) setError(initialError)
  }, [initialError])

  const [pendingUser, setPendingUser] = useState<UserProfile | null>(null)
  const [selectedModules, setSelectedModules] = useState<string[]>(['content', 'orders', 'tools'])
  const [engineReady, setEngineReady] = useState(false)

  useEffect(() => {
    let active = true
    const poll = async () => {
      const ok = await checkBackendReady()
      if (active) setEngineReady(ok)
    }
    poll()
    const timer = window.setInterval(poll, 800)
    return () => {
      active = false
      window.clearInterval(timer)
    }
  }, [])

  const handleForgotPassword = async () => {
    setError('')
    setInfoMsg('')
    const clean = tgUsername.trim()
    if (!clean) {
      setError('Введите ваш юзернейм Telegram, чтобы сбросить пароль')
      return
    }
    try {
      const res = await apiRequest<{ ok: boolean; message: string }>('/api/auth/forgot-password', {
        method: 'POST',
        body: JSON.stringify({ tg_username: clean }),
      })
      setInfoMsg(res.message || 'Уведомление отправлено в Telegram (@obhodpaybot)')
    } catch (err: any) {
      setError(err.message || 'Не удалось отправить запрос в Telegram')
    }
  }

  const handleAuth = async () => {
    setError('')
    setInfoMsg('')
    try {
      if (!engineReady) {
        const ok = await waitForBackend(8000)
        setEngineReady(ok)
        if (!ok) {
          setError('Локальное ядро ещё запускается (127.0.0.1:8765). Попробуйте через пару секунд.')
          return
        }
      }
      const endpoint = mode === 'login' ? '/api/auth/login' : '/api/auth/register'
      const body =
        mode === 'login'
          ? { tg_username: tgUsername, password }
          : { tg_username: tgUsername, password, full_name: fullName }

      const res = await apiRequest<{ ok: boolean; user: UserProfile }>(endpoint, {
        method: 'POST',
        body: JSON.stringify(body),
      })

      if (res.user.onboarding_done && res.user.workspace?.nodes?.length) {
        onComplete(res.user)
      } else {
        setPendingUser(res.user)
      }
    } catch (err: any) {
      setError(err.message || 'Ошибка авторизации')
    }
  }

  const toggleMod = (id: string) => {
    setSelectedModules((prev) =>
      prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id],
    )
  }

  const finishOnboarding = async () => {
    if (!pendingUser) return
    const nodes = buildDefaultNodes(selectedModules)
    const res = await apiRequest<{ ok: boolean; user: UserProfile }>('/api/auth/workspace', {
      method: 'POST',
      body: JSON.stringify({
        user_id: pendingUser.id,
        onboarding_done: true,
        workspace: { nodes, edges: [], enabledModules: selectedModules },
      }),
    })
    onComplete(res.user)
  }

  return (
    <div className="relative w-full h-full bg-[#09090B] flex items-center justify-center p-6 select-none">
      <div className="fixed bottom-4 right-5 font-mono-num text-[10px] tracking-[0.22em] text-zinc-500/80 uppercase pointer-events-none select-none">
        by OBHOD STUDIO
      </div>
      <motion.div
        initial={{ opacity: 0, y: 12 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ type: 'spring', stiffness: 320, damping: 28 }}
        className="w-full max-w-md rounded-2xl bg-[#111114] border border-white/[0.08] overflow-hidden"
      >
        <div className="relative px-6 py-5 border-b border-white/[0.08] overflow-hidden">
          <AsciiEdgeEffect active intensity={0.24} />
          <div className="relative z-10">
            <div className="flex items-center justify-between gap-2">
              <div className="font-mono-num text-[10px] tracking-widest text-zinc-500 uppercase">
                OBHOD SPACE // COMMERCIAL EDITION
              </div>
              <div className="inline-flex items-center gap-1.5 font-mono-num text-[9.5px] text-zinc-400">
                <span
                  className={`w-1.5 h-1.5 rounded-full ${
                    engineReady ? 'bg-emerald-400' : 'bg-amber-400 animate-pulse'
                  }`}
                />
                <span>{engineReady ? 'Ядро 8765 OK' : 'Подключение к ядру...'}</span>
              </div>
            </div>
            <h1 className="text-lg font-semibold text-zinc-100 mt-1">
              {pendingUser
                ? 'Сборка рабочего пространства'
                : mode === 'login'
                ? 'Вход в аккаунт'
                : 'Регистрация'}
            </h1>
          </div>
        </div>

        {!pendingUser ? (
          <form
            onSubmit={(e) => {
              e.preventDefault()
              handleAuth()
            }}
            className="p-6 space-y-3.5"
          >
            {mode === 'register' && (
              <div>
                <label className="block text-[11px] text-zinc-400 mb-1">Никнейм</label>
                <input
                  value={fullName}
                  onChange={(e) => setFullName(e.target.value)}
                  placeholder="Alex Mercer"
                  className="w-full select-text bg-[#09090B] border border-white/10 rounded-lg px-3 py-2 text-xs text-zinc-100 focus:outline-none focus:border-white/25"
                />
              </div>
            )}

            <div>
              <label className="block text-[11px] text-zinc-400 mb-1">Юзернейм Telegram</label>
              <input
                type="text"
                value={tgUsername}
                onChange={(e) => setTgUsername(e.target.value)}
                placeholder="@username"
                className="w-full select-text bg-[#09090B] border border-white/10 rounded-lg px-3 py-2 font-mono-num text-xs text-zinc-100 focus:outline-none focus:border-white/25"
              />
            </div>

            <div>
              <label className="block text-[11px] text-zinc-400 mb-1">
                {mode === 'register' ? 'Создайте пароль' : 'Пароль'}
              </label>
              <input
                type="password"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder="••••••••"
                className="w-full select-text bg-[#09090B] border border-white/10 rounded-lg px-3 py-2 text-xs text-zinc-100 focus:outline-none focus:border-white/25"
              />
            </div>

            {error && (
              <div className="text-xs text-rose-400 bg-rose-500/10 border border-rose-500/20 rounded-lg px-3 py-2">
                {error}
              </div>
            )}

            {infoMsg && (
              <div className="text-xs text-emerald-300 bg-emerald-500/10 border border-emerald-500/20 rounded-lg px-3 py-2">
                {infoMsg}
              </div>
            )}

            <div className="flex items-center justify-between pt-2">
              <div className="flex items-center gap-3">
                <button
                  type="button"
                  onClick={() => {
                    setMode(mode === 'login' ? 'register' : 'login')
                    setError('')
                    setInfoMsg('')
                  }}
                  className="text-xs text-zinc-400 hover:text-zinc-200"
                >
                  {mode === 'login' ? 'Создать аккаунт' : 'Уже есть аккаунт'}
                </button>
                {mode === 'login' && (
                  <button
                    type="button"
                    onClick={handleForgotPassword}
                    className="text-xs text-zinc-500 hover:text-zinc-300"
                  >
                    Забыли пароль?
                  </button>
                )}
              </div>

              <button type="submit" className="hidden" aria-hidden="true" />
              <MorphButton
                label={mode === 'login' ? 'Войти' : 'Продолжить'}
                onAction={handleAuth}
              />
            </div>
          </form>
        ) : (
          <div className="p-6 space-y-4">
            <div className="flex items-center justify-between text-xs bg-[#09090B] border border-white/[0.07] rounded-lg px-3 py-2">
              <span className="text-zinc-400 inline-flex items-center gap-1.5">
                <ShieldCheck className="w-3.5 h-3.5 text-zinc-300" />
                Тариф: <strong className="text-zinc-100 uppercase font-mono-num">{pendingUser.tier}</strong>
              </span>
              <span className="font-mono-num text-[11px] text-zinc-500">
                @{pendingUser.tg_username || pendingUser.email}
              </span>
            </div>

            <div className="space-y-2">
              <div className="text-xs text-zinc-400">Выбери ветки рабочего пространства:</div>
              {[
                {
                  id: 'content',
                  title: 'Ветка «TikTok / Контент»',
                  desc: 'TikTok Warmer Pro, Media Downloader, TikTok Studio, заметки',
                },
                {
                  id: 'orders',
                  title: 'Ветка «Заказы»',
                  desc: 'Радар заказов СНГ (KZ, RU, BY, UA + Telegram)',
                },
                {
                  id: 'tools',
                  title: 'Ветка «Инструменты» + AI Workspace',
                  desc: 'Gemini / GPT-4o / DeepSeek / Claude без ключей + Курсы валют',
                },
              ].map((m) => {
                const active = selectedModules.includes(m.id)
                return (
                  <div
                    key={m.id}
                    onClick={() => toggleMod(m.id)}
                    className={`flex items-center justify-between p-3 rounded-xl border cursor-pointer ${
                      active
                        ? 'bg-[#18181B] border-white/20'
                        : 'bg-[#09090B] border-white/[0.07] hover:border-white/15'
                    }`}
                  >
                    <div>
                      <div className="text-xs font-medium text-zinc-100">{m.title}</div>
                      <div className="text-[10.5px] text-zinc-500">{m.desc}</div>
                    </div>
                    <div
                      className={`w-4 h-4 rounded flex items-center justify-center border ${
                        active ? 'bg-zinc-100 border-zinc-100 text-zinc-950' : 'border-white/20'
                      }`}
                    >
                      {active && <Check className="w-3 h-3" />}
                    </div>
                  </div>
                )
              })}
            </div>

            <div className="flex justify-end pt-1">
              <MorphButton label="Собрать пространство" onAction={finishOnboarding} />
            </div>
          </div>
        )}
      </motion.div>
    </div>
  )
}
