export interface OrderTaskTag {
  label: string
  tone?: 'neutral' | 'emerald' | 'sky' | 'amber'
}

export interface ShortTaskSummaryResult {
  summary: string
  tags: OrderTaskTag[]
  fullText: string
  hasMore: boolean
}

const EMOJI_SPAM_RE =
  /[\u{1F300}-\u{1FAFF}\u{2600}-\u{27BF}\u{2300}-\u{23FF}\u{FE0F}]/gu

const HASHTAG_RE = /(?:^|\s)#[a-zA-Zа-яА-ЯёЁ0-9_]+/g

const PROMO_TAIL_RE =
  /(?:подпис(?:ывайтесь|аться)|наш\s+канал|больше\s+заказов|разместить\s+(?:заказ|вакансию)|реклама\s+в\s+канале|отклик(?:нуться|аться)?\s*[:\-–—]?\s*@?\S*|писать\s+(?:в\s+лс|сюда|в\s+тг|в\s+telegram|мне)\s*[:\-–—]?\s*@?\S*|контакт(?:ы)?\s*[:\-–—]?\s*@?\S*|связь\s*[:\-–—]?\s*@?\S*|t\.me\/\S+|https?:\/\/\S+|@[a-zA-Z0-9_]{3,})/gi

const GREETING_FLUFF_RE =
  /^(?:всем\s+привет|привет\s+всем|приветствую|здравствуйте|добрый\s+(?:день|вечер|утро)|доброго\s+времени\s+суток|коллеги|друзья|ребята|срочно|внимание|ищу\s+исполнителя|ищем\s+исполнителя|ищу\s+специалиста|ищем\s+специалиста|требуется\s+специалист|требуется\s+фрилансер|нужен\s+специалист|нужен\s+фрилансер|задача|описание(?:\s+задачи)?|тз)[\s,!.:;\-–—]+/i

const FIELD_PREFIX_RE =
  /(?:^|[\n|•·])\s*(?:компания|город|локация|зарплата|занятость|формат(?:\s+работы)?|опыт(?:\s+работы)?|оплата|бюджет|дедлайн|срок(?:и)?)\s*:\s*/gi

function stripNoise(raw: string): string {
  if (!raw) return ''
  return raw
    .replace(/<[^>]+>/g, ' ')
    .replace(/&#8381;/g, '₽')
    .replace(/&nbsp;/g, ' ')
    .replace(/&quot;/g, '"')
    .replace(/&amp;/g, '&')
    .replace(EMOJI_SPAM_RE, ' ')
    .replace(HASHTAG_RE, ' ')
    .replace(/[ \t]+/g, ' ')
    .trim()
}

function extractTags(raw: string, budget?: string): OrderTaskTag[] {
  const tags: OrderTaskTag[] = []
  const seen = new Set<string>()
  const lower = raw.toLowerCase()

  const add = (label: string, tone: OrderTaskTag['tone'] = 'neutral') => {
    const key = label.toLowerCase()
    if (seen.has(key) || tags.length >= 4) return
    seen.add(key)
    tags.push({ label, tone })
  }

  // 1. Format (Удалённо / Фриланс)
  if (/(удалён|удален|remote|дистанц|онлайн|фриланс|freelance)/i.test(lower)) {
    add('Удалённо', 'emerald')
  }

  // 2. Deadline / Срок
  const deadlineMatch = raw.match(
    /(?:срок(?:и)?|дедлайн|нужно\s+(?:сделать|запустить)|за)\s*[:\-–—]?\s*(\d{1,2}\s*(?:час(?:а|ов)?|дн(?:я|ей)?|недел[иьюя]|месяц(?:а|ев)?)|сегодня|завтра|срочно)/i,
  )
  if (deadlineMatch) {
    const rawTerm = deadlineMatch[1].trim()
    add(`Срок: ${rawTerm}`, 'amber')
  }

  // 3. Tech / Deliverable format
  const formats: Array<[RegExp, string]> = [
    [/telegram|телеграм|тг[\s-]?бот|tg\s*bot|aiogram|mini\s*app/i, 'Telegram'],
    [/лендинг|landing|tilda|webflow|wordpress|сайт|react|next\.?js/i, 'Web / Сайт'],
    [/figma|фигма|ui\/ux|логотип|баннер|дизайн|инфографик/i, 'Дизайн'],
    [/reels|рилс|shorts|tiktok|монтаж|premiere|after\s*effects|capcut/i, 'Видео'],
    [/python|парсер|скрипт|автоматизац|n8n|api|бот/i, 'Код / Скрипт'],
    [/таргет|smm|смм|seo|копирайт/i, 'Маркетинг'],
  ]
  for (const [re, lbl] of formats) {
    if (re.test(lower)) {
      add(lbl, 'sky')
      break
    }
  }

  // 4. Budget pill if explicit sum exists (not generic "Договорная")
  const cleanBudget = (budget || '').trim()
  if (
    cleanBudget &&
    !/^(договорная|negotiable|в сообщении|remote \/ negotiable)$/i.test(cleanBudget)
  ) {
    add(cleanBudget, 'emerald')
  }

  return tags
}

/**
 * Cleans messy raw Telegram/freelance posts into a structured, human-readable
 * 1–2 sentence task summary ("Кратко о задаче") with compact detail tags and no awkward mid-word cutoffs.
 */
export function buildShortTaskSummary(
  rawText: string,
  title = '',
  budget = '',
): ShortTaskSummaryResult {
  const fullClean = stripNoise(rawText)
    .replace(/\n{3,}/g, '\n\n')
    .trim()

  const tags = extractTags(`${title} ${rawText}`, budget)

  if (!fullClean || fullClean.length < 10) {
    const fallback = title
      ? `${title}. Подробности и ТЗ доступны по ссылке на заказ.`
      : 'Онлайн-заказ. Откройте источник для подробного ТЗ.'
    return {
      summary: fallback,
      tags,
      fullText: fullClean,
      hasMore: false,
    }
  }

  // Remove channel promo tails, contact links, and boilerplate headers for the summary
  let body = fullClean
    .replace(PROMO_TAIL_RE, ' ')
    .replace(FIELD_PREFIX_RE, '. ')
    .replace(/\r?\n+/g, '. ')
    .replace(/\s+/g, ' ')
    .replace(/\.{2,}/g, '.')
    .replace(/\s*\.\s*/g, '. ')
    .trim()

  // Strip repeated greeting / fluff prefixes
  for (let i = 0; i < 3; i++) {
    const stripped = body.replace(GREETING_FLUFF_RE, '').trim()
    if (stripped === body) break
    body = stripped
  }

  // Avoid repeating the exact title at the start of the summary
  const normTitle = stripNoise(title).toLowerCase()
  if (normTitle.length >= 8 && body.toLowerCase().startsWith(normTitle)) {
    const rest = body.slice(normTitle.length).replace(/^[\s\-–—|/·:,;.!?]+/, '').trim()
    if (rest.length >= 16) body = rest
  }

  // Split into clean sentences and take 1–2 most informative sentences (up to ~165 chars)
  const rawSentences = body
    .split(/(?<=[.!?])\s+/)
    .map((s) => s.replace(/^[\s\-–—|/·:,;•]+|[\s\-–—|/·:,;•]+$/g, '').trim())
    .filter((s) => s.length >= 12)

  let picked = ''
  for (const sent of rawSentences) {
    if (!picked) {
      picked = sent
      if (picked.length >= 105) break
    } else if (picked.length + sent.length + 1 <= 175) {
      picked = `${picked} ${sent}`
      break
    } else {
      break
    }
  }

  if (!picked) {
    picked = body
  }

  // Clean word-boundary cap (NEVER chop mid-word!)
  if (picked.length > 175) {
    const cut = picked.slice(0, 172)
    const lastPunct = Math.max(cut.lastIndexOf('.'), cut.lastIndexOf('!'), cut.lastIndexOf('?'))
    if (lastPunct >= 75) {
      picked = cut.slice(0, lastPunct + 1)
    } else {
      const lastSpace = cut.lastIndexOf(' ')
      picked = (lastSpace > 80 ? cut.slice(0, lastSpace) : cut).replace(/[\s,;:\-–—]+$/, '') + '…'
    }
  }

  if (picked) {
    picked = picked[0].toUpperCase() + picked.slice(1)
    if (!/[.!?…]$/.test(picked)) picked += '.'
  }

  const hasMore = fullClean.length > picked.length + 28
  return {
    summary: picked || 'Откройте источник для просмотра полного описания задачи.',
    tags,
    fullText: fullClean,
    hasMore,
  }
}

export function formatRelativeTimeRu(timestampMs: number | null | undefined): string {
  if (!timestampMs || !Number.isFinite(timestampMs)) return 'только что'
  const ms = timestampMs < 1e12 ? timestampMs * 1000 : timestampMs
  const diffSec = Math.max(0, Math.floor((Date.now() - ms) / 1000))
  if (diffSec < 45) return 'только что'
  const mins = Math.floor(diffSec / 60)
  if (mins < 60) return `${mins} мин назад`
  const hrs = Math.floor(mins / 60)
  if (hrs < 24) return `${hrs} ч назад`
  return `${Math.floor(hrs / 24)} дн назад`
}
