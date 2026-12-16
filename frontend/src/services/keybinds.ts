export const PALETTE_KEYBIND_KEY = 'hq_palette_keybind'
export const TIDY_KEYBIND_KEY = 'hq_tidy_keybind'
export const DEFAULT_PALETTE_KEYBIND = 'F1'
export const DEFAULT_TIDY_KEYBIND = 'Alt+T'
export const KEYBINDS_CHANGED_EVENT = 'hq-keybinds-changed'

const BROKEN_PALETTE_BINDS = new Set(['', ' ', 'space', 'alt+space'])

export function getPaletteKeybind(): string {
  try {
    const saved = localStorage.getItem(PALETTE_KEYBIND_KEY)
    if (!saved || BROKEN_PALETTE_BINDS.has(saved.trim().toLowerCase())) {
      return DEFAULT_PALETTE_KEYBIND
    }
    return saved
  } catch {
    return DEFAULT_PALETTE_KEYBIND
  }
}

export function setPaletteKeybindStorage(bind: string): string {
  const clean = bind.trim() || DEFAULT_PALETTE_KEYBIND
  try {
    localStorage.setItem(PALETTE_KEYBIND_KEY, clean)
  } catch {
    // ignore
  }
  window.dispatchEvent(new Event(KEYBINDS_CHANGED_EVENT))
  return clean
}

export function getTidyKeybind(): string {
  try {
    const saved = localStorage.getItem(TIDY_KEYBIND_KEY)
    if (!saved || saved.trim().toLowerCase() === 'space') {
      return DEFAULT_TIDY_KEYBIND
    }
    return saved
  } catch {
    return DEFAULT_TIDY_KEYBIND
  }
}

export function setTidyKeybindStorage(bind: string): string {
  const clean = bind.trim() || DEFAULT_TIDY_KEYBIND
  try {
    localStorage.setItem(TIDY_KEYBIND_KEY, clean)
  } catch {
    // ignore
  }
  window.dispatchEvent(new Event(KEYBINDS_CHANGED_EVENT))
  return clean
}

export function isEditableElement(target: EventTarget | null): boolean {
  const el = target as HTMLElement | null
  if (!el) return false
  const tag = (el.tagName || '').toUpperCase()
  return (
    tag === 'INPUT' ||
    tag === 'TEXTAREA' ||
    tag === 'SELECT' ||
    tag === 'WEBVIEW' ||
    Boolean(el.isContentEditable)
  )
}

export function formatRecordedKeybind(e: KeyboardEvent): { bind: string | null; error?: string } {
  if (['Control', 'Alt', 'Shift', 'Meta'].includes(e.key)) {
    return { bind: null }
  }
  if (e.code === 'Space' && !e.ctrlKey && !e.metaKey && !e.altKey) {
    return {
      bind: null,
      error: 'Пробел без Ctrl/Alt нельзя назначить — мешает вводу текста',
    }
  }
  const mods: string[] = []
  if (e.ctrlKey || e.metaKey) mods.push('Ctrl')
  if (e.altKey) mods.push('Alt')
  if (e.shiftKey) mods.push('Shift')
  const keyLabel = e.code === 'Space' ? 'Space' : e.key.length === 1 ? e.key.toUpperCase() : e.key
  return { bind: [...mods, keyLabel].join('+') }
}

export function matchesKeybind(e: KeyboardEvent, bind: string): boolean {
  if (!bind || !bind.trim()) return false
  const parts = bind.split('+').map((p) => p.trim()).filter(Boolean)
  if (!parts.length) return false
  const keyPart = parts[parts.length - 1].toLowerCase()
  const needCtrl = parts.some((p) => p.toLowerCase() === 'ctrl')
  const needAlt = parts.some((p) => p.toLowerCase() === 'alt')
  const needShift = parts.some((p) => p.toLowerCase() === 'shift')
  const pressedKey = e.code === 'Space' ? 'space' : e.key.toLowerCase()
  return (
    (e.ctrlKey || e.metaKey) === needCtrl &&
    e.altKey === needAlt &&
    e.shiftKey === needShift &&
    pressedKey === keyPart
  )
}
