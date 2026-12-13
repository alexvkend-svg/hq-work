import React, { useEffect, useState } from 'react'
import { RefreshCw, Trash2 } from 'lucide-react'
import { MarketRates, WorkspaceNode } from '../../types'
import { apiRequest } from '../../services/api'

interface MarketsNodeCardProps {
  node: WorkspaceNode
  onDelete: (id: string) => void
}

const FIAT_CODES = ['USD', 'EUR', 'KZT', 'RUB', 'UAH', 'BYN']
const CRYPTO_CODES = ['BTC', 'ETH', 'TON', 'SOL', 'USDT']

export const MarketsNodeCard: React.FC<MarketsNodeCardProps> = ({ node, onDelete }) => {
  const [rates, setRates] = useState<MarketRates | null>(null)
  const [amount, setAmount] = useState('100')
  const [baseCode, setBaseCode] = useState('USD')
  const [promoIdx, setPromoIdx] = useState(0)
  const [promoCollapsed, setPromoCollapsed] = useState(false)

  useEffect(() => {
    const t = setInterval(() => setPromoIdx((i) => (i + 1) % 2), 25000)
    return () => clearInterval(t)
  }, [])

  const loadRates = () => {
    apiRequest<MarketRates>('/api/markets/rates')
      .then((d) => setRates(d))
      .catch(() => {})
  }

  useEffect(() => {
    loadRates()
    const t = setInterval(loadRates, 60000)
    return () => clearInterval(t)
  }, [])

  const numericAmount = parseFloat(amount.replace(',', '.')) || 0

  const convertToUsd = (val: number, code: string): number => {
    if (!rates) return 0
    if (code === 'USD') return val
    if (rates.fiat[code]) return val / rates.fiat[code]
    if (rates.crypto[code]) return val * rates.crypto[code].price
    return val
  }

  const usdValue = convertToUsd(numericAmount, baseCode)

  const formatConverted = (code: string): string => {
    if (!rates) return '—'
    if (rates.fiat[code]) {
      const v = usdValue * rates.fiat[code]
      return v >= 1000 ? v.toFixed(0) : v.toFixed(2)
    }
    if (rates.crypto[code]) {
      const v = usdValue / Math.max(0.0001, rates.crypto[code].price)
      return v < 1 ? v.toFixed(5) : v.toFixed(3)
    }
    return '—'
  }

  return (
    <div
      className="space-y-3 text-xs"
      onPointerDown={(e) => e.stopPropagation()}
      onWheel={(e) => e.stopPropagation()}
    >
      {/* Crypto Dot-Matrix Strip */}
      <div className="space-y-1.5">
        <div className="flex items-center justify-between text-[10px] font-mono-num text-zinc-500">
          <span>CRYPTO / USD</span>
          <button
            type="button"
            onClick={loadRates}
            className="inline-flex items-center gap-1 hover:text-zinc-200 transition-colors"
          >
            <RefreshCw className="w-2.5 h-2.5" />
            {rates?.live ? 'LIVE' : 'SYNC'}
          </button>
        </div>

        <div className="grid grid-cols-2 gap-1.5">
          {CRYPTO_CODES.slice(0, 4).map((sym) => {
            const c = rates?.crypto[sym]
            const chg = c?.change24h ?? 0
            return (
              <div
                key={sym}
                className="bg-[#09090B] border border-white/[0.07] rounded-lg px-2.5 py-2 flex items-center justify-between"
              >
                <div>
                  <div className="font-mono-num text-[10px] text-zinc-500">{sym}</div>
                  <div className="font-dot-matrix text-sm text-zinc-100">
                    ${c ? (c.price >= 100 ? c.price.toFixed(0) : c.price.toFixed(2)) : '—'}
                  </div>
                </div>
                <span
                  className={`font-mono-num text-[10px] ${
                    chg >= 0 ? 'text-emerald-400/80' : 'text-rose-400/80'
                  }`}
                >
                  {chg >= 0 ? `+${chg}%` : `${chg}%`}
                </span>
              </div>
            )
          })}
        </div>
      </div>

      {/* Instant Converter */}
      <div className="bg-[#09090B] border border-white/[0.08] rounded-lg p-2.5 space-y-2">
        <div className="text-[10px] font-mono-num uppercase text-zinc-500">Конвертер</div>
        <div className="flex items-center gap-1.5">
          <input
            value={amount}
            onChange={(e) => setAmount(e.target.value)}
            className="flex-1 bg-[#111114] border border-white/10 rounded px-2 py-1 font-dot-matrix text-sm text-zinc-100 focus:outline-none focus:border-white/25"
          />
          <select
            value={baseCode}
            onChange={(e) => setBaseCode(e.target.value)}
            className="bg-[#111114] border border-white/10 rounded px-2 py-1.5 font-mono-num text-[11px] text-zinc-200 focus:outline-none"
          >
            {[...FIAT_CODES, ...CRYPTO_CODES].map((code) => (
              <option key={code} value={code} className="bg-[#111114]">
                {code}
              </option>
            ))}
          </select>
        </div>

        <div className="grid grid-cols-3 gap-1.5 pt-1">
          {FIAT_CODES.filter((c) => c !== baseCode)
            .slice(0, 6)
            .map((code) => (
              <div key={code} className="bg-[#111114] border border-white/[0.06] rounded px-2 py-1">
                <div className="font-mono-num text-[9px] text-zinc-500">{code}</div>
                <div className="font-dot-matrix text-xs text-zinc-200 truncate">
                  {formatConverted(code)}
                </div>
              </div>
            ))}
        </div>
      </div>

      {/* Native OBHOD PAY Promo */}
      <div className="bg-[#09090B] border border-white/[0.08] rounded-lg px-2.5 py-2 space-y-1">
        <div className="flex items-center justify-between">
          <span className="font-mono-num text-[9px] tracking-wider uppercase text-zinc-500">
            OBHOD PAY · PARTNER
          </span>
          <button
            type="button"
            onClick={() => setPromoCollapsed((v) => !v)}
            className="text-[9.5px] text-zinc-500 hover:text-zinc-300"
          >
            {promoCollapsed ? 'Развернуть' : 'Свернуть'}
          </button>
        </div>
        {!promoCollapsed && (
          <button
            type="button"
            onClick={() => {
              const url = promoIdx === 0 ? 'https://t.me/obhodpaybot' : 'https://t.me/obhodpay'
              if (window.hqElectron?.openExternal) window.hqElectron.openExternal(url)
              else window.open(url, '_blank')
            }}
            className="w-full text-left text-[10.5px] text-zinc-300 hover:text-white leading-snug"
          >
            {promoIdx === 0 ? (
              <>
                Оплата зарубежных сервисов, ChatGPT, Spotify и пополнение Steam без лишних комиссий —{' '}
                <span className="font-semibold text-zinc-100">OBHOD PAY</span> (@obhodpaybot)
              </>
            ) : (
              <>
                Актуальные курсы, новости и раздачи бонусов в нашем Telegram-канале —{' '}
                <span className="font-semibold text-zinc-100">@obhodpay</span>
              </>
            )}
          </button>
        )}
      </div>

      <div className="flex justify-end">
        <button
          type="button"
          onClick={() => onDelete(node.id)}
          className="inline-flex items-center gap-1 text-[10px] text-zinc-600 hover:text-rose-400 transition-colors"
        >
          <Trash2 className="w-3 h-3" />
          Удалить
        </button>
      </div>
    </div>
  )
}
