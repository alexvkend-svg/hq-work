import React, { useEffect, useRef, useState } from 'react'
import { Play, Pause, RotateCcw, CloudRain, Waves, Trash2 } from 'lucide-react'
import { WorkspaceNode } from '../../types'
import { sound } from '../../services/sound'

interface FocusAmbientNodeCardProps {
  node: WorkspaceNode
  onDelete: (id: string) => void
}

export const FocusAmbientNodeCard: React.FC<FocusAmbientNodeCardProps> = ({ node, onDelete }) => {
  const [minutesPreset, setMinutesPreset] = useState(25)
  const [secondsLeft, setSecondsLeft] = useState(25 * 60)
  const [running, setRunning] = useState(false)
  const [ambient, setAmbient] = useState<'off' | 'rain' | 'brown'>('off')
  const [vol, setVol] = useState(0.25)

  const audioCtxRef = useRef<AudioContext | null>(null)
  const gainRef = useRef<GainNode | null>(null)
  const sourceRef = useRef<AudioBufferSourceNode | null>(null)

  useEffect(() => {
    if (!running) return
    const t = setInterval(() => {
      setSecondsLeft((s) => {
        if (s <= 1) {
          setRunning(false)
          sound.playSuccess()
          return 0
        }
        return s - 1
      })
    }, 1000)
    return () => clearInterval(t)
  }, [running])

  // Procedural Web Audio API ambient noise generator (Rain / Brown noise)
  useEffect(() => {
    const stopNoise = () => {
      try {
        sourceRef.current?.stop()
      } catch {
        // ignore
      }
      sourceRef.current = null
    }

    stopNoise()
    if (ambient === 'off') return

    const AudioCtx = window.AudioContext || (window as any).webkitAudioContext
    if (!AudioCtx) return
    if (!audioCtxRef.current) audioCtxRef.current = new AudioCtx()
    const ctx = audioCtxRef.current
    if (ctx.state === 'suspended') ctx.resume().catch(() => {})

    const bufSize = ctx.sampleRate * 3
    const buffer = ctx.createBuffer(1, bufSize, ctx.sampleRate)
    const out = buffer.getChannelData(0)

    if (ambient === 'brown') {
      let lastOut = 0
      for (let i = 0; i < bufSize; i++) {
        const white = Math.random() * 2 - 1
        out[i] = (lastOut + 0.02 * white) / 1.02
        lastOut = out[i]
        out[i] *= 2.8
      }
    } else {
      // Rain (pink-ish filtered texture)
      let b0 = 0, b1 = 0, b2 = 0
      for (let i = 0; i < bufSize; i++) {
        const white = Math.random() * 2 - 1
        b0 = 0.997 * b0 + white * 0.029
        b1 = 0.985 * b1 + white * 0.032
        b2 = 0.950 * b2 + white * 0.048
        out[i] = (b0 + b1 + b2 + white * 0.06) * 0.6
      }
    }

    const src = ctx.createBufferSource()
    src.buffer = buffer
    src.loop = true

    const filter = ctx.createBiquadFilter()
    filter.type = 'lowpass'
    filter.frequency.value = ambient === 'brown' ? 320 : 1200

    const gain = ctx.createGain()
    gain.gain.value = vol

    src.connect(filter)
    filter.connect(gain)
    gain.connect(ctx.destination)
    src.start()

    sourceRef.current = src
    gainRef.current = gain

    return stopNoise
  }, [ambient])

  useEffect(() => {
    if (gainRef.current) {
      gainRef.current.gain.value = vol
    }
  }, [vol])

  useEffect(() => {
    return () => {
      try {
        sourceRef.current?.stop()
      } catch {
        // ignore
      }
      sourceRef.current = null
      if (audioCtxRef.current && audioCtxRef.current.state !== 'closed') {
        audioCtxRef.current.close().catch(() => {})
      }
      audioCtxRef.current = null
    }
  }, [])

  const mm = String(Math.floor(secondsLeft / 60)).padStart(2, '0')
  const ss = String(secondsLeft % 60).padStart(2, '0')

  return (
    <div
      className="space-y-3 text-xs"
      onPointerDown={(e) => e.stopPropagation()}
      onWheel={(e) => e.stopPropagation()}
    >
      <div className="bg-[#09090B] border border-white/[0.08] rounded-xl p-3 flex items-center justify-between">
        <div className="font-dot-matrix text-3xl text-white">
          {mm}:{ss}
        </div>
        <div className="flex items-center gap-1.5">
          <button
            type="button"
            onClick={() => {
              sound.playClick()
              setRunning((v) => !v)
            }}
            className="h-8 px-3 rounded-full bg-zinc-100 hover:bg-white text-zinc-950 font-medium inline-flex items-center gap-1.5"
          >
            {running ? <Pause className="w-3.5 h-3.5" /> : <Play className="w-3.5 h-3.5" />}
            {running ? 'Пауза' : 'Спринт'}
          </button>
          <button
            type="button"
            onClick={() => {
              setRunning(false)
              setSecondsLeft(minutesPreset * 60)
            }}
            className="h-8 w-8 rounded-full bg-[#18181B] border border-white/10 flex items-center justify-center text-zinc-400 hover:text-zinc-100"
          >
            <RotateCcw className="w-3.5 h-3.5" />
          </button>
        </div>
      </div>

      {/* Presets */}
      <div className="grid grid-cols-3 gap-1.5">
        {[15, 25, 50].map((m) => (
          <button
            key={m}
            type="button"
            onClick={() => {
              setMinutesPreset(m)
              setSecondsLeft(m * 60)
              setRunning(false)
            }}
            className={`py-1 rounded-lg border font-mono-num text-[11px] ${
              minutesPreset === m
                ? 'bg-[#18181B] text-zinc-100 border-white/25'
                : 'bg-[#09090B] text-zinc-500 border-white/[0.07]'
            }`}
          >
            {m}m
          </button>
        ))}
      </div>

      {/* Procedural Ambient Noise */}
      <div className="bg-[#09090B] border border-white/[0.07] rounded-lg p-2.5 space-y-2">
        <div className="flex items-center justify-between gap-1.5">
          <button
            type="button"
            onClick={() => setAmbient(ambient === 'rain' ? 'off' : 'rain')}
            className={`flex-1 py-1.5 rounded-lg border text-[11px] inline-flex items-center justify-center gap-1.5 ${
              ambient === 'rain'
                ? 'bg-zinc-100 text-zinc-950 border-white/20 font-medium'
                : 'bg-[#111114] text-zinc-400 border-white/10'
            }`}
          >
            <CloudRain className="w-3.5 h-3.5" /> Дождь
          </button>
          <button
            type="button"
            onClick={() => setAmbient(ambient === 'brown' ? 'off' : 'brown')}
            className={`flex-1 py-1.5 rounded-lg border text-[11px] inline-flex items-center justify-center gap-1.5 ${
              ambient === 'brown'
                ? 'bg-zinc-100 text-zinc-950 border-white/20 font-medium'
                : 'bg-[#111114] text-zinc-400 border-white/10'
            }`}
          >
            <Waves className="w-3.5 h-3.5" /> Brown Noise
          </button>
        </div>
        {ambient !== 'off' && (
          <input
            type="range"
            min={0.05}
            max={0.6}
            step={0.05}
            value={vol}
            onChange={(e) => setVol(parseFloat(e.target.value))}
            className="w-full accent-zinc-200"
          />
        )}
      </div>

      <div className="flex justify-end">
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
