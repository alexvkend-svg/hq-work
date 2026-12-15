import React, { useEffect, useState } from 'react';
import { Bell, Code2, Layers, Palette, Plus, Trash2, Type, Upload } from 'lucide-react';
import { ALL_WIDGET_TYPES, Scenario, WidgetType } from '../types/scenario';
import { DEFAULT_TELEGRAM_PUSH } from '../viral/viralTypes';
import { TelegramPushEditor } from '../viral/TelegramPushBanner';
import { api } from '../api';

interface ScenarioEditorProps {
  scenario: Scenario;
  onChange: (next: Scenario) => void;
  controlledTab?: TabKey;
  hideTabBar?: boolean;
}

type TabKey = 'lyrics' | 'widgets' | 'pushes' | 'design' | 'json';

export const ScenarioEditor: React.FC<ScenarioEditorProps> = ({
  scenario,
  onChange,
  controlledTab,
  hideTabBar = false,
}) => {
  const [internalTab, setTab] = useState<TabKey>(controlledTab || 'widgets');
  const tab = controlledTab || internalTab;
  const [rawJson, setRawJson] = useState('');
  const [jsonError, setJsonError] = useState<string | null>(null);
  const [uploadingBg, setUploadingBg] = useState(false);

  useEffect(() => {
    if (tab === 'json') {
      setRawJson(JSON.stringify(scenario, null, 2));
      setJsonError(null);
    }
  }, [tab, scenario]);

  const applyJson = () => {
    try {
      const parsed = JSON.parse(rawJson) as Scenario;
      if (!parsed.track || !parsed.theme) {
        throw new Error('JSON должен содержать поля track и theme');
      }
      onChange(parsed);
      setJsonError(null);
    } catch (err) {
      setJsonError(err instanceof Error ? err.message : 'Невалидный JSON');
    }
  };

  const handleBgUpload = async (file: File | null) => {
    if (!file) return;
    setUploadingBg(true);
    try {
      const res = await api.uploadBackground(file);
      onChange({
        ...scenario,
        backgroundMedia: {
          ...scenario.backgroundMedia,
          url: res.url,
          type: res.type,
        },
      });
    } catch {
      // handled silently
    } finally {
      setUploadingBg(false);
    }
  };

  const tabs: { key: TabKey; label: string; icon: React.ReactNode }[] = [
    { key: 'widgets', label: `Виджеты (${scenario.widgets.length})`, icon: <Layers className="w-3.5 h-3.5" /> },
    { key: 'lyrics', label: `Слова (${scenario.lyrics.length})`, icon: <Type className="w-3.5 h-3.5" /> },
    { key: 'pushes', label: `Пуши (${scenario.pushes.length})`, icon: <Bell className="w-3.5 h-3.5" /> },
    { key: 'design', label: 'Дизайн / Промо', icon: <Palette className="w-3.5 h-3.5" /> },
    { key: 'json', label: 'JSON', icon: <Code2 className="w-3.5 h-3.5" /> },
  ];

  return (
    <div className="rounded-2xl border border-white/10 bg-[#111114]/90 flex flex-col min-h-0 flex-1 overflow-hidden">
      {/* Tab Header */}
      {!hideTabBar && (
        <div className="flex items-center gap-1 border-b border-white/10 p-2 overflow-x-auto">
          {tabs.map((t) => (
            <button
              key={t.key}
              type="button"
              onClick={() => setTab(t.key)}
              className={`inline-flex items-center gap-1.5 rounded-xl px-3 py-1.5 text-xs font-semibold whitespace-nowrap transition ${
                tab === t.key
                  ? 'bg-zinc-100/20 text-zinc-100 border border-white/25'
                  : 'text-slate-400 hover:text-white hover:bg-white/5 border border-transparent'
              }`}
            >
              {t.icon}
              <span>{t.label}</span>
            </button>
          ))}
        </div>
      )}

      {/* Tab Body */}
      <div className="p-3.5 overflow-y-auto flex-1 space-y-3">
        {/* WIDGETS TAB */}
        {tab === 'widgets' && (
          <div className="space-y-2.5">
            <div className="flex justify-between items-center">
              <span className="text-xs text-slate-400">Контекстные iOS-виджеты (12 типов)</span>
              <button
                type="button"
                onClick={() => {
                  const lastEnd = scenario.widgets.length
                    ? scenario.widgets[scenario.widgets.length - 1].endMs
                    : 0;
                  const def = ALL_WIDGET_TYPES[0];
                  onChange({
                    ...scenario,
                    widgets: [
                      ...scenario.widgets,
                      {
                        id: `w_${Date.now()}`,
                        startMs: Math.min(lastEnd, Math.max(0, scenario.durationMs - 3000)),
                        endMs: Math.min(scenario.durationMs, lastEnd + 3500),
                        type: def.type,
                        props: { ...def.defaultProps },
                      },
                    ],
                  });
                }}
                className="inline-flex items-center gap-1 rounded-lg bg-zinc-100/20 hover:bg-zinc-100/30 border border-white/20 px-2.5 py-1 text-xs font-semibold text-zinc-100"
              >
                <Plus className="w-3.5 h-3.5" /> Добавить виджет
              </button>
            </div>

            {scenario.widgets.map((w, idx) => (
              <div key={w.id || idx} className="rounded-xl bg-slate-950/70 border border-white/10 p-3 space-y-2">
                <div className="flex items-center gap-2">
                  <select
                    value={w.type}
                    onChange={(e) => {
                      const nextType = e.target.value as WidgetType;
                      const def = ALL_WIDGET_TYPES.find((x) => x.type === nextType);
                      const next = [...scenario.widgets];
                      next[idx] = { ...w, type: nextType, props: { ...(def?.defaultProps || {}) } };
                      onChange({ ...scenario, widgets: next });
                    }}
                    className="flex-1 rounded-lg bg-slate-900 border border-white/10 px-2.5 py-1.5 text-xs font-semibold text-white"
                  >
                    {ALL_WIDGET_TYPES.map((wt) => (
                      <option key={wt.type} value={wt.type}>
                        {wt.label}
                      </option>
                    ))}
                  </select>

                  <input
                    type="number"
                    value={w.startMs}
                    step={200}
                    onChange={(e) => {
                      const next = [...scenario.widgets];
                      next[idx] = { ...w, startMs: Number(e.target.value) };
                      onChange({ ...scenario, widgets: next });
                    }}
                    className="w-20 rounded-lg bg-slate-900 border border-white/10 px-2 py-1.5 text-xs font-mono text-slate-200"
                    title="startMs"
                  />
                  <span className="text-slate-500 text-xs">–</span>
                  <input
                    type="number"
                    value={w.endMs}
                    step={200}
                    onChange={(e) => {
                      const next = [...scenario.widgets];
                      next[idx] = { ...w, endMs: Number(e.target.value) };
                      onChange({ ...scenario, widgets: next });
                    }}
                    className="w-20 rounded-lg bg-slate-900 border border-white/10 px-2 py-1.5 text-xs font-mono text-slate-200"
                    title="endMs"
                  />

                  <button
                    type="button"
                    onClick={() =>
                      onChange({ ...scenario, widgets: scenario.widgets.filter((_, i) => i !== idx) })
                    }
                    className="p-1.5 rounded-lg text-slate-400 hover:text-rose-400 hover:bg-rose-500/10"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                </div>

                {/* Inline props editor */}
                <div className="grid grid-cols-2 gap-2">
                  {Object.entries(w.props || {}).map(([k, v]) => (
                    <label key={k} className="flex flex-col gap-0.5 text-[11px] text-slate-400">
                      <span>{k}</span>
                      <input
                        type="text"
                        value={String(v)}
                        onChange={(e) => {
                          const val = e.target.value;
                          const next = [...scenario.widgets];
                          const parsed =
                            val === 'true' ? true : val === 'false' ? false : !isNaN(Number(val)) && val.trim() !== '' && typeof v === 'number' ? Number(val) : val;
                          next[idx] = { ...w, props: { ...w.props, [k]: parsed } };
                          onChange({ ...scenario, widgets: next });
                        }}
                        className="rounded-lg bg-slate-900/90 border border-white/10 px-2 py-1 text-xs text-slate-100"
                      />
                    </label>
                  ))}
                </div>
              </div>
            ))}
          </div>
        )}

        {/* LYRICS TAB */}
        {tab === 'lyrics' && (
          <div className="space-y-2">
            <div className="flex justify-between items-center text-xs text-slate-400">
              <span>Тайминги слов (мс), неон и растягивание гласных</span>
              <button
                type="button"
                onClick={() => {
                  const last = scenario.lyrics[scenario.lyrics.length - 1];
                  const startMs = last ? last.endMs + 100 : 500;
                  onChange({
                    ...scenario,
                    lyrics: [
                      ...scenario.lyrics,
                      {
                        word: 'слово',
                        startMs,
                        endMs: startMs + 600,
                        lineIndex: last ? last.lineIndex : 0,
                        highlight: false,
                        stretch: false,
                      },
                    ],
                  });
                }}
                className="inline-flex items-center gap-1 rounded-lg bg-zinc-100/20 border border-white/20 px-2.5 py-1 text-xs font-semibold text-zinc-100"
              >
                <Plus className="w-3.5 h-3.5" /> Слово
              </button>
            </div>

            <div className="space-y-1.5">
              {scenario.lyrics.map((w, idx) => (
                <div
                  key={idx}
                  className="grid grid-cols-[1fr_70px_70px_48px_auto_auto_auto] items-center gap-1.5 rounded-xl bg-slate-950/70 border border-white/5 px-2.5 py-1.5"
                >
                  <input
                    type="text"
                    value={w.word}
                    onChange={(e) => {
                      const next = [...scenario.lyrics];
                      next[idx] = { ...w, word: e.target.value };
                      onChange({ ...scenario, lyrics: next });
                    }}
                    className="rounded-lg bg-slate-900 border border-white/10 px-2 py-1 text-xs font-semibold text-white"
                  />
                  <input
                    type="number"
                    step={50}
                    value={w.startMs}
                    onChange={(e) => {
                      const next = [...scenario.lyrics];
                      next[idx] = { ...w, startMs: Number(e.target.value) };
                      onChange({ ...scenario, lyrics: next });
                    }}
                    className="rounded-lg bg-slate-900 border border-white/10 px-1.5 py-1 text-[11px] font-mono text-slate-300"
                    title="startMs"
                  />
                  <input
                    type="number"
                    step={50}
                    value={w.endMs}
                    onChange={(e) => {
                      const next = [...scenario.lyrics];
                      next[idx] = { ...w, endMs: Number(e.target.value) };
                      onChange({ ...scenario, lyrics: next });
                    }}
                    className="rounded-lg bg-slate-900 border border-white/10 px-1.5 py-1 text-[11px] font-mono text-slate-300"
                    title="endMs"
                  />
                  <input
                    type="number"
                    value={w.lineIndex}
                    onChange={(e) => {
                      const next = [...scenario.lyrics];
                      next[idx] = { ...w, lineIndex: Number(e.target.value) };
                      onChange({ ...scenario, lyrics: next });
                    }}
                    className="rounded-lg bg-slate-900 border border-white/10 px-1.5 py-1 text-[11px] font-mono text-slate-400"
                    title="Строка #"
                  />
                  <button
                    type="button"
                    onClick={() => {
                      const next = [...scenario.lyrics];
                      next[idx] = { ...w, highlight: !w.highlight, color: !w.highlight ? scenario.theme.accent : null };
                      onChange({ ...scenario, lyrics: next });
                    }}
                    className={`px-2 py-1 rounded-lg text-[10px] font-bold ${
                      w.highlight ? 'bg-zinc-100/25 text-zinc-100 border border-white/25' : 'bg-white/5 text-slate-500'
                    }`}
                    title="Неоновая подсветка"
                  >
                    NEON
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      const next = [...scenario.lyrics];
                      next[idx] = { ...w, stretch: !w.stretch };
                      onChange({ ...scenario, lyrics: next });
                    }}
                    className={`px-2 py-1 rounded-lg text-[10px] font-bold ${
                      w.stretch ? 'bg-violet-500/25 text-violet-300 border border-violet-500/40' : 'bg-white/5 text-slate-500'
                    }`}
                    title="Растягивать гласную"
                  >
                    AAA
                  </button>
                  <button
                    type="button"
                    onClick={() =>
                      onChange({ ...scenario, lyrics: scenario.lyrics.filter((_, i) => i !== idx) })
                    }
                    className="p-1 text-slate-500 hover:text-rose-400"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                </div>
              ))}
            </div>
          </div>
        )}

        {/* PUSHES TAB */}
        {tab === 'pushes' && (
          <div className="space-y-2.5">
            <TelegramPushEditor
              value={scenario.telegramPush || DEFAULT_TELEGRAM_PUSH}
              onChange={(nextTg) => onChange({ ...scenario, telegramPush: nextTg })}
            />
            <div className="flex justify-between items-center">
              <span className="text-xs text-slate-400">Вылетающие сверху iOS-уведомления</span>
              <button
                type="button"
                onClick={() =>
                  onChange({
                    ...scenario,
                    pushes: [
                      ...scenario.pushes,
                      {
                        id: `p_${Date.now()}`,
                        startMs: 3000,
                        durationMs: 3600,
                        app: 'Сообщения',
                        title: 'Новое сообщение',
                        body: 'Ты ещё не спишь?',
                      },
                    ],
                  })
                }
                className="inline-flex items-center gap-1 rounded-lg bg-zinc-100/20 border border-white/20 px-2.5 py-1 text-xs font-semibold text-zinc-100"
              >
                <Plus className="w-3.5 h-3.5" /> Добавить пуш
              </button>
            </div>

            {scenario.pushes.map((p, idx) => (
              <div key={p.id || idx} className="rounded-xl bg-slate-950/70 border border-white/10 p-3 space-y-2">
                <div className="grid grid-cols-[1fr_1fr_80px_80px_auto] gap-2 items-center">
                  <input
                    type="text"
                    value={p.app}
                    onChange={(e) => {
                      const next = [...scenario.pushes];
                      next[idx] = { ...p, app: e.target.value };
                      onChange({ ...scenario, pushes: next });
                    }}
                    placeholder="Приложение"
                    className="rounded-lg bg-slate-900 border border-white/10 px-2.5 py-1.5 text-xs text-white"
                  />
                  <input
                    type="text"
                    value={p.title}
                    onChange={(e) => {
                      const next = [...scenario.pushes];
                      next[idx] = { ...p, title: e.target.value };
                      onChange({ ...scenario, pushes: next });
                    }}
                    placeholder="Заголовок"
                    className="rounded-lg bg-slate-900 border border-white/10 px-2.5 py-1.5 text-xs text-white"
                  />
                  <input
                    type="number"
                    step={200}
                    value={p.startMs}
                    onChange={(e) => {
                      const next = [...scenario.pushes];
                      next[idx] = { ...p, startMs: Number(e.target.value) };
                      onChange({ ...scenario, pushes: next });
                    }}
                    className="rounded-lg bg-slate-900 border border-white/10 px-2 py-1.5 text-xs font-mono text-slate-300"
                    title="startMs"
                  />
                  <input
                    type="number"
                    step={200}
                    value={p.durationMs}
                    onChange={(e) => {
                      const next = [...scenario.pushes];
                      next[idx] = { ...p, durationMs: Number(e.target.value) };
                      onChange({ ...scenario, pushes: next });
                    }}
                    className="rounded-lg bg-slate-900 border border-white/10 px-2 py-1.5 text-xs font-mono text-slate-300"
                    title="durationMs"
                  />
                  <button
                    type="button"
                    onClick={() =>
                      onChange({ ...scenario, pushes: scenario.pushes.filter((_, i) => i !== idx) })
                    }
                    className="p-1.5 text-slate-400 hover:text-rose-400"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                </div>
                <input
                  type="text"
                  value={p.body}
                  onChange={(e) => {
                    const next = [...scenario.pushes];
                    next[idx] = { ...p, body: e.target.value };
                    onChange({ ...scenario, pushes: next });
                  }}
                  placeholder="Текст уведомления..."
                  className="w-full rounded-lg bg-slate-900 border border-white/10 px-2.5 py-1.5 text-xs text-slate-200"
                />
              </div>
            ))}
          </div>
        )}

        {/* DESIGN & PROMO TAB */}
        {tab === 'design' && (
          <div className="space-y-4">
            {/* Theme & Status Bar */}
            <div className="rounded-xl bg-slate-950/70 border border-white/10 p-3 space-y-2.5">
              <div className="text-xs font-semibold text-white">Стиль, статус-бар и типографика</div>
              <div className="grid grid-cols-2 gap-2.5">
                <label className="flex flex-col gap-1 text-[11px] text-slate-400">
                  <span>Время в статус-баре</span>
                  <input
                    type="text"
                    value={scenario.theme.statusTime}
                    onChange={(e) =>
                      onChange({ ...scenario, theme: { ...scenario.theme, statusTime: e.target.value } })
                    }
                    className="rounded-lg bg-slate-900 border border-white/10 px-2.5 py-1.5 text-xs text-white"
                  />
                </label>
                <label className="flex flex-col gap-1 text-[11px] text-slate-400">
                  <span>Вотермарк</span>
                  <input
                    type="text"
                    value={scenario.theme.watermark}
                    onChange={(e) =>
                      onChange({ ...scenario, theme: { ...scenario.theme, watermark: e.target.value } })
                    }
                    className="rounded-lg bg-slate-900 border border-white/10 px-2.5 py-1.5 text-xs text-white"
                  />
                </label>
                <label className="flex flex-col gap-1 text-[11px] text-slate-400">
                  <span>Главный неон</span>
                  <input
                    type="color"
                    value={scenario.theme.accent}
                    onChange={(e) =>
                      onChange({ ...scenario, theme: { ...scenario.theme, accent: e.target.value } })
                    }
                    className="h-8 w-full rounded-lg bg-slate-900 border border-white/10 cursor-pointer"
                  />
                </label>
                <label className="flex flex-col gap-1 text-[11px] text-slate-400">
                  <span>Второй акцент</span>
                  <input
                    type="color"
                    value={scenario.theme.secondaryAccent}
                    onChange={(e) =>
                      onChange({ ...scenario, theme: { ...scenario.theme, secondaryAccent: e.target.value } })
                    }
                    className="h-8 w-full rounded-lg bg-slate-900 border border-white/10 cursor-pointer"
                  />
                </label>
              </div>

              <div className="flex items-center gap-2 pt-1">
                <span className="text-[11px] text-slate-400">Появление текста:</span>
                {(['word', 'char'] as const).map((m) => (
                  <button
                    key={m}
                    type="button"
                    onClick={() =>
                      onChange({ ...scenario, theme: { ...scenario.theme, typographyMode: m } })
                    }
                    className={`rounded-lg px-2.5 py-1 text-xs font-semibold ${
                      scenario.theme.typographyMode === m
                        ? 'bg-zinc-100 text-slate-950'
                        : 'bg-white/10 text-slate-300'
                    }`}
                  >
                    {m === 'word' ? 'По словам' : 'По буквам'}
                  </button>
                ))}
              </div>
            </div>

            {/* Custom Background Video / GIF */}
            <div className="rounded-xl bg-slate-950/70 border border-white/10 p-3 space-y-2">
              <div className="flex items-center justify-between">
                <span className="text-xs font-semibold text-white">Фоновое видео / GIF-луп</span>
                <label className="cursor-pointer inline-flex items-center gap-1.5 rounded-lg bg-white/10 hover:bg-white/15 px-2.5 py-1 text-xs font-medium text-white">
                  <Upload className="w-3.5 h-3.5" />
                  <span>{uploadingBg ? 'Загрузка...' : 'Загрузить MP4 / GIF'}</span>
                  <input
                    type="file"
                    accept="video/*,image/gif,image/*"
                    className="hidden"
                    onChange={(e) => handleBgUpload(e.target.files?.[0] || null)}
                  />
                </label>
              </div>
              {scenario.backgroundMedia.url && (
                <div className="flex items-center justify-between text-[11px] text-slate-400">
                  <span className="truncate">{scenario.backgroundMedia.url}</span>
                  <button
                    type="button"
                    onClick={() =>
                      onChange({
                        ...scenario,
                        backgroundMedia: { url: '', type: 'none', opacity: 0.85 },
                      })
                    }
                    className="text-rose-400 hover:underline ml-2"
                  >
                    Сбросить
                  </button>
                </div>
              )}
            </div>

            {/* Native iOS Telegram Push Overlay */}
            <TelegramPushEditor
              value={scenario.telegramPush || DEFAULT_TELEGRAM_PUSH}
              onChange={(nextTg) => onChange({ ...scenario, telegramPush: nextTg })}
            />

            {/* Promo Slot */}
            <div className="rounded-xl bg-slate-950/70 border border-white/10 p-3 space-y-2.5">
              <div className="flex items-center justify-between gap-2">
                <span className="text-xs font-semibold text-white">Промо-карточка в медиа-окне</span>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() =>
                      onChange({
                        ...scenario,
                        promoSlot: {
                          ...scenario.promoSlot,
                          enabled: true,
                          badge: 'OBHOD PAY',
                          title: 'Оплата ChatGPT, Spotify и Steam',
                          subtitle: '@obhodpaybot · Без лишних комиссий',
                        },
                      })
                    }
                    className="px-2 py-0.5 rounded bg-zinc-100 hover:bg-white text-zinc-950 text-[10px] font-medium"
                  >
                    Пресет OBHOD PAY
                  </button>
                  <label className="inline-flex items-center gap-1.5 text-xs text-slate-300 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={scenario.promoSlot.enabled}
                    onChange={(e) =>
                      onChange({
                        ...scenario,
                        promoSlot: { ...scenario.promoSlot, enabled: e.target.checked },
                      })
                    }
                    className="accent-sky-500"
                  />
                  <span>Вкл</span>
                </label>
                </div>
              </div>

              <div className="grid grid-cols-2 gap-2">
                <input
                  type="text"
                  value={scenario.promoSlot.badge}
                  onChange={(e) =>
                    onChange({ ...scenario, promoSlot: { ...scenario.promoSlot, badge: e.target.value } })
                  }
                  placeholder="Бейдж (TELEGRAM)"
                  className="rounded-lg bg-slate-900 border border-white/10 px-2.5 py-1.5 text-xs text-white"
                />
                <div className="flex gap-1.5">
                  <input
                    type="number"
                    step={500}
                    value={scenario.promoSlot.startMs}
                    onChange={(e) =>
                      onChange({ ...scenario, promoSlot: { ...scenario.promoSlot, startMs: Number(e.target.value) } })
                    }
                    className="w-1/2 rounded-lg bg-slate-900 border border-white/10 px-2 py-1.5 text-xs font-mono text-slate-300"
                    title="startMs"
                  />
                  <input
                    type="number"
                    step={500}
                    value={scenario.promoSlot.endMs}
                    onChange={(e) =>
                      onChange({ ...scenario, promoSlot: { ...scenario.promoSlot, endMs: Number(e.target.value) } })
                    }
                    className="w-1/2 rounded-lg bg-slate-900 border border-white/10 px-2 py-1.5 text-xs font-mono text-slate-300"
                    title="endMs"
                  />
                </div>
              </div>

              <input
                type="text"
                value={scenario.promoSlot.title}
                onChange={(e) =>
                  onChange({ ...scenario, promoSlot: { ...scenario.promoSlot, title: e.target.value } })
                }
                placeholder="Заголовок промо"
                className="w-full rounded-lg bg-slate-900 border border-white/10 px-2.5 py-1.5 text-xs text-white"
              />
              <input
                type="text"
                value={scenario.promoSlot.subtitle}
                onChange={(e) =>
                  onChange({ ...scenario, promoSlot: { ...scenario.promoSlot, subtitle: e.target.value } })
                }
                placeholder="Подзаголовок / ссылка на ТГК"
                className="w-full rounded-lg bg-slate-900 border border-white/10 px-2.5 py-1.5 text-xs text-slate-300"
              />
            </div>
          </div>
        )}

        {/* RAW JSON TAB */}
        {tab === 'json' && (
          <div className="space-y-2 h-full flex flex-col">
            <textarea
              value={rawJson}
              onChange={(e) => setRawJson(e.target.value)}
              spellCheck={false}
              className="w-full flex-1 min-h-[320px] rounded-xl bg-slate-950 border border-white/10 p-3 font-mono text-xs text-sky-200 focus:outline-none focus:border-sky-500"
            />
            {jsonError && <div className="text-xs text-rose-400">{jsonError}</div>}
            <button
              type="button"
              onClick={applyJson}
              className="self-end rounded-xl bg-zinc-100 hover:bg-white px-4 py-1.5 text-xs font-bold text-slate-950"
            >
              Применить JSON
            </button>
          </div>
        )}
      </div>
    </div>
  );
};
