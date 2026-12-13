import React, { useEffect, useRef, useState } from 'react'
import { ArrowLeft, ArrowRight, Globe, Moon, RotateCw, Trash2 } from 'lucide-react'
import { WorkspaceNode } from '../../types'
import { sound } from '../../services/sound'

interface DarkBrowserNodeCardProps {
  node: WorkspaceNode
  onChange: (updated: WorkspaceNode) => void
  onDelete: (id: string) => void
}

const DARK_INJECT_CSS = `
  html {
    filter: invert(0.92) hue-rotate(180deg) !important;
    background: #111114 !important;
  }
  img, video, picture, canvas, svg, [style*="background-image"] {
    filter: invert(1) hue-rotate(180deg) !important;
  }
`

export const DarkBrowserNodeCard: React.FC<DarkBrowserNodeCardProps> = ({
  node,
  onChange,
  onDelete,
}) => {
  const initialUrl = node.browserUrl || 'https://www.google.com'
  const [urlInput, setUrlInput] = useState(initialUrl)
  const [activeUrl, setActiveUrl] = useState(initialUrl)
  const [darkForce, setDarkForce] = useState(true)
  const webviewRef = useRef<any>(null)
  const isElectron = typeof window !== 'undefined' && Boolean(window.hqElectron)

  useEffect(() => {
    const wv = webviewRef.current
    if (!wv || !isElectron) return
    const onDomReady = () => {
      if (darkForce) {
        try {
          wv.insertCSS(DARK_INJECT_CSS)
        } catch {
          // ignore
        }
      }
    }
    const onNavigate = (ev: any) => {
      if (ev?.url) setUrlInput(ev.url)
    }
    wv.addEventListener('dom-ready', onDomReady)
    wv.addEventListener('did-navigate', onNavigate)
    return () => {
      wv.removeEventListener('dom-ready', onDomReady)
      wv.removeEventListener('did-navigate', onNavigate)
    }
  }, [darkForce, isElectron])

  const navigateTo = (e: React.FormEvent) => {
    e.preventDefault()
    sound.playClick()
    let target = urlInput.trim()
    if (!target) return
    if (!/^https?:\/\//i.test(target)) {
      target = target.includes('.')
        ? `https://${target}`
        : `https://www.google.com/search?q=${encodeURIComponent(target)}`
    }
    setUrlInput(target)
    setActiveUrl(target)
    onChange({ ...node, browserUrl: target })
  }

  return (
    <div
      className="flex flex-col gap-2 h-full min-h-0 text-xs"
      onPointerDown={(e) => e.stopPropagation()}
      onWheel={(e) => e.stopPropagation()}
    >
      <form onSubmit={navigateTo} className="flex items-center gap-1 shrink-0">
        <button
          type="button"
          onClick={() => webviewRef.current?.goBack?.()}
          className="h-7 w-7 rounded-lg bg-[#09090B] border border-white/10 flex items-center justify-center text-zinc-400 hover:text-zinc-100"
        >
          <ArrowLeft className="w-3 h-3" />
        </button>
        <button
          type="button"
          onClick={() => webviewRef.current?.goForward?.()}
          className="h-7 w-7 rounded-lg bg-[#09090B] border border-white/10 flex items-center justify-center text-zinc-400 hover:text-zinc-100"
        >
          <ArrowRight className="w-3 h-3" />
        </button>
        <button
          type="button"
          onClick={() => webviewRef.current?.reload?.()}
          className="h-7 w-7 rounded-lg bg-[#09090B] border border-white/10 flex items-center justify-center text-zinc-400 hover:text-zinc-100"
        >
          <RotateCw className="w-3 h-3" />
        </button>

        <div className="flex-1 flex items-center bg-[#09090B] border border-white/10 rounded-lg px-2 h-7">
          <Globe className="w-3 h-3 text-zinc-500 mr-1.5 shrink-0" />
          <input
            value={urlInput}
            onChange={(e) => setUrlInput(e.target.value)}
            placeholder="https://..."
            className="w-full bg-transparent text-[11px] text-zinc-100 focus:outline-none font-mono-num"
          />
        </div>

        <button
          type="button"
          onClick={() => {
            sound.play(darkForce ? 'toggleOff' : 'toggleOn')
            setDarkForce((v) => !v)
          }}
          title="Принудительная тёмная тема"
          className={`h-7 px-2 rounded-lg border flex items-center gap-1 text-[10px] ${
            darkForce
              ? 'bg-zinc-100 text-zinc-950 border-white/20 font-medium'
              : 'bg-[#09090B] text-zinc-400 border-white/10'
          }`}
        >
          <Moon className="w-3 h-3" />
        </button>
      </form>

      <div className="flex-1 min-h-[220px] rounded-xl overflow-hidden border border-white/[0.08] bg-[#09090B]">
        {isElectron ? (
          <webview
            ref={webviewRef}
            src={activeUrl}
            style={{ width: '100%', height: '100%', background: '#111114' }}
          />
        ) : (
          <iframe
            src={activeUrl}
            title="HQ Dark Browser"
            className="w-full h-full border-0 bg-[#111114]"
            style={darkForce ? { filter: 'invert(0.92) hue-rotate(180deg)' } : undefined}
          />
        )}
      </div>

      <div className="flex justify-end shrink-0">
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
