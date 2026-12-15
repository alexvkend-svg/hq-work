import React, { Component, ErrorInfo, ReactNode, useEffect } from 'react'
import ReactDOM from 'react-dom'
import { AlertTriangle, RotateCcw, X } from 'lucide-react'
import { LyricWorkspaceNodeCard } from './nodes/LyricWorkspaceNodeCard'
import { Scenario } from '../modules/lyric_studio/types/scenario'
import { WorkspaceNode } from '../types'
import { sound } from '../services/sound'

interface ErrorBoundaryProps {
  onClose: () => void
  children: ReactNode
}

interface ErrorBoundaryState {
  hasError: boolean
  errorMessage: string
}

class StudioErrorBoundary extends Component<ErrorBoundaryProps, ErrorBoundaryState> {
  constructor(props: ErrorBoundaryProps) {
    super(props)
    this.state = { hasError: false, errorMessage: '' }
  }

  static getDerivedStateFromError(error: Error): ErrorBoundaryState {
    return {
      hasError: true,
      errorMessage: error?.message || 'Непредвиденная ошибка рендера TikTok Studio',
    }
  }

  componentDidCatch(error: Error, info: ErrorInfo) {
    console.error('[TikTokStudioModal] Render error:', error, info)
  }

  render() {
    if (this.state.hasError) {
      return (
        <div className="flex flex-col items-center justify-center h-full w-full p-8 text-center gap-4">
          <div className="w-12 h-12 rounded-2xl bg-rose-500/15 border border-rose-500/30 flex items-center justify-center text-rose-400">
            <AlertTriangle className="w-6 h-6" />
          </div>
          <div className="space-y-1 max-w-md">
            <div className="text-sm font-semibold text-zinc-100">Ошибка открытия TikTok Studio</div>
            <div className="text-xs text-zinc-400 font-mono-num break-words">
              {this.state.errorMessage}
            </div>
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => this.setState({ hasError: false, errorMessage: '' })}
              className="h-8 px-4 rounded-lg bg-zinc-100 hover:bg-white text-zinc-950 text-xs font-medium inline-flex items-center gap-1.5"
            >
              <RotateCcw className="w-3.5 h-3.5" />
              Повторить
            </button>
            <button
              type="button"
              onClick={this.props.onClose}
              className="h-8 px-4 rounded-lg bg-[#18181B] hover:bg-zinc-800 border border-white/10 text-xs text-zinc-300"
            >
              Закрыть
            </button>
          </div>
        </div>
      )
    }
    return this.props.children
  }
}

interface TikTokStudioModalProps {
  open: boolean
  scenario: Scenario
  onScenarioChange: (next: Scenario) => void
  onRenderDone: (filename: string) => void
  onClose: () => void
  onNotify?: (msg: string) => void
}

const MODAL_STUDIO_NODE: WorkspaceNode = {
  id: 'tiktok-studio-portal',
  parentId: null,
  kind: 'lyric-workspace',
  title: 'TikTok Studio',
  subtitle: 'Lyrics · AI Carousels · 60fps',
  x: 0,
  y: 0,
  expanded: true,
}

export const TikTokStudioModal: React.FC<TikTokStudioModalProps> = ({
  open,
  scenario,
  onScenarioChange,
  onRenderDone,
  onClose,
  onNotify,
}) => {
  useEffect(() => {
    if (!open) return
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault()
        sound.playClose()
        onClose()
      }
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [open, onClose])

  if (!open || typeof document === 'undefined') return null

  return ReactDOM.createPortal(
    <div
      data-testid="tiktok-studio-modal-backdrop"
      role="dialog"
      aria-modal="true"
      aria-label="TikTok Studio"
      onPointerDown={(e) => {
        e.stopPropagation()
        if (e.target === e.currentTarget) {
          sound.playClose()
          onClose()
        }
      }}
      onWheel={(e) => e.stopPropagation()}
      style={{
        position: 'fixed',
        inset: 0,
        zIndex: 99999,
        background: 'rgba(5, 6, 9, 0.86)',
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
        opacity: 1,
        visibility: 'visible',
        pointerEvents: 'auto',
      }}
    >
      <div
        data-testid="tiktok-studio-modal"
        onPointerDown={(e) => e.stopPropagation()}
        style={{
          width: 'min(1240px, 94vw)',
          height: 'min(860px, 90vh)',
          background: 'rgba(16, 18, 23, 0.98)',
          border: '1px solid rgba(255, 255, 255, 0.12)',
          borderRadius: 18,
          boxShadow: '0 32px 90px rgba(0, 0, 0, 0.82), inset 0 1px 0 rgba(255, 255, 255, 0.08)',
          display: 'flex',
          flexDirection: 'column',
          overflow: 'hidden',
          position: 'relative',
          opacity: 1,
          visibility: 'visible',
        }}
      >
        <div className="flex-1 min-h-0 flex flex-col p-3.5 overflow-hidden">
          <StudioErrorBoundary onClose={onClose}>
            <LyricWorkspaceNodeCard
              node={MODAL_STUDIO_NODE}
              scenario={scenario}
              onScenarioChange={onScenarioChange}
              onRenderDone={onRenderDone}
              onCloseBranch={() => {
                sound.playClose()
                onClose()
              }}
              onNotify={onNotify}
            />
          </StudioErrorBoundary>
        </div>

        {/* Fallback corner close affordance in case internal bar is ever occluded */}
        <button
          type="button"
          onClick={() => {
            sound.playClose()
            onClose()
          }}
          aria-label="Закрыть TikTok Studio"
          className="sr-only"
        >
          <X className="w-4 h-4" />
        </button>
      </div>
    </div>,
    document.body,
  )
}
