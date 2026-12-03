import type { EventItem, VEvent } from '../types'

// Shared date math for the calendar views. Week starts Monday.

export type CalView = 'day' | '3day' | 'week' | 'month' | 'year'

export const MS_DAY = 24 * 60 * 60 * 1000

export function startOfDay(d: Date): Date {
  return new Date(d.getFullYear(), d.getMonth(), d.getDate())
}

export function addDays(d: Date, n: number): Date {
  const r = new Date(d)
  r.setDate(r.getDate() + n)
  return startOfDay(r)
}

export function sameDay(a: Date, b: Date): boolean {
  return (
    a.getFullYear() === b.getFullYear() &&
    a.getMonth() === b.getMonth() &&
    a.getDate() === b.getDate()
  )
}

// Monday-based weekday index (0 = Mon … 6 = Sun).
export function mondayIndex(d: Date): number {
  return (d.getDay() + 6) % 7
}

// Shift `d` by `n` whole months, clamping the day to the target month's
// length so Jan 31 → Feb 28 instead of overflowing into March.
export function addMonths(d: Date, n: number): Date {
  const target = new Date(d.getFullYear(), d.getMonth() + n, 1)
  const lastDay = new Date(
    target.getFullYear(),
    target.getMonth() + 1,
    0,
  ).getDate()
  target.setDate(Math.min(d.getDate(), lastDay))
  return target
}

// Tint a calendar colour for use as an event-block fill: the colour at
// low alpha over the theme background, so the block reads clearly as
// "this calendar's colour" while staying readable in both themes.
// Accepts #rgb / #rrggbb hex; anything else (e.g. a CSS variable like
// 'var(--color-accent)') returns null so callers fall back to the
// theme's accent-soft. This is the block-fill counterpart of the
// accent-soft derivation in theme.ts.
export function tintHex(hex: string, alpha = 0.2): string | null {
  const m = /^#([0-9a-fA-F]{3}|[0-9a-fA-F]{6})$/.exec(hex.trim())
  if (!m) return null
  let r: number, g: number, b: number
  if (m[1].length === 3) {
    r = parseInt(m[1][0] + m[1][0], 16)
    g = parseInt(m[1][1] + m[1][1], 16)
    b = parseInt(m[1][2] + m[1][2], 16)
  } else {
    r = parseInt(m[1].slice(0, 2), 16)
    g = parseInt(m[1].slice(2, 4), 16)
    b = parseInt(m[1].slice(4, 6), 16)
  }
  return `rgba(${r}, ${g}, ${b}, ${alpha})`
}

export function startOfWeek(d: Date): Date {
  return addDays(startOfDay(d), -mondayIndex(d))
}

// ISO-8601 week number (weeks start Monday; week 1 is the one containing
// the first Thursday of the year).
export function isoWeek(d: Date): number {
  const t = new Date(d.getFullYear(), d.getMonth(), d.getDate())
  // Thursday of this week decides the year the week belongs to.
  t.setDate(t.getDate() - ((t.getDay() + 6) % 7) + 3)
  const firstThu = new Date(t.getFullYear(), 0, 4)
  firstThu.setDate(firstThu.getDate() - ((firstThu.getDay() + 6) % 7) + 3)
  return (
    1 + Math.round((t.getTime() - firstThu.getTime()) / (7 * MS_DAY))
  )
}

// Local calendar date in ISO YYYY-MM-DD form. Weather providers use the same
// representation, so zero-based Date months must be normalised here.
export function dayKey(d: Date): string {
  const month = String(d.getMonth() + 1).padStart(2, '0')
  const day = String(d.getDate()).padStart(2, '0')
  return `${d.getFullYear()}-${month}-${day}`
}

// 42 day-cells (6×7, Mon-aligned) covering the month of `anchor`.
export function monthGridDays(anchor: Date): Date[] {
  const first = new Date(anchor.getFullYear(), anchor.getMonth(), 1)
  const gridStart = addDays(first, -mondayIndex(first))
  return Array.from({ length: 42 }, (_, i) => addDays(gridStart, i))
}

// The contiguous day span a view renders, as [start, endExclusive).
// month/year callers use monthGridDays / per-month grids instead.
export function viewDayRange(view: CalView, anchor: Date): {
  start: Date
  end: Date
  days: Date[]
} {
  let start: Date
  let count: number
  if (view === 'day') {
    start = startOfDay(anchor)
    count = 1
  } else if (view === '3day') {
    start = startOfDay(anchor)
    count = 3
  } else {
    // week
    start = startOfWeek(anchor)
    count = 7
  }
  const days = Array.from({ length: count }, (_, i) => addDays(start, i))
  return { start, end: addDays(start, count), days }
}

// Step the anchor by one "page" in the given view's natural unit.
export function stepAnchor(view: CalView, anchor: Date, dir: 1 | -1): Date {
  switch (view) {
    case 'day':
      return addDays(anchor, dir)
    case '3day':
      return addDays(anchor, 3 * dir)
    case 'week':
      return addDays(anchor, 7 * dir)
    case 'month':
      return new Date(anchor.getFullYear(), anchor.getMonth() + dir, 1)
    case 'year':
      return new Date(anchor.getFullYear() + dir, anchor.getMonth(), 1)
  }
}

// Bucket events by dayKey across [rangeStart, rangeEnd). Multi-day events
// land in every day they span; DTEND is exclusive (RFC 5545). Recurring
// events are placed at their base DTSTART only (no expansion yet).
export function bucketByDay(
  events: EventItem[],
  rangeStart: Date,
  rangeEnd: Date,
): Map<string, EventItem[]> {
  const map = new Map<string, EventItem[]>()
  const lo = rangeStart.getTime()
  const hi = rangeEnd.getTime()
  for (const item of events) {
    const s = item.event.start
    if (!s) continue
    const hasRealEnd = !!(item.event.end && item.event.end > s)
    const e = hasRealEnd ? item.event.end! : s
    if (e.getTime() < lo || s.getTime() >= hi) continue
    let cur = startOfDay(new Date(Math.max(s.getTime(), lo)))
    // Last instant the event actually occupies. DTEND is exclusive, so for
    // any event with a real duration (all-day OR timed) the last touched
    // day is the one containing end-1ms — this keeps an event ending at
    // exactly 00:00 on its own day instead of bleeding a zero-height
    // sliver onto the next. Point events (no end) stay on their start day.
    const lastMs = Math.min(
      hasRealEnd || item.event.allDay ? e.getTime() - 1 : e.getTime(),
      hi - 1,
    )
    let guard = 0
    while (cur.getTime() <= lastMs && guard++ < 400) {
      const k = dayKey(cur)
      const arr = map.get(k)
      if (arr) arr.push(item)
      else map.set(k, [item])
      cur = addDays(cur, 1)
    }
  }
  for (const arr of map.values()) {
    arr.sort((a, b) => {
      if (a.event.allDay !== b.event.allDay) return a.event.allDay ? -1 : 1
      return (a.event.start?.getTime() ?? 0) - (b.event.start?.getTime() ?? 0)
    })
  }
  return map
}

export function timeLabel(d: Date): string {
  return d.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })
}

// Toolbar title for the current view + anchor.
export function rangeTitle(view: CalView, anchor: Date): string {
  if (view === 'year') return String(anchor.getFullYear())
  if (view === 'month') {
    return anchor.toLocaleDateString([], { month: 'long', year: 'numeric' })
  }
  const { days } = viewDayRange(view, anchor)
  const first = days[0]
  const last = days[days.length - 1]
  if (view === 'day') {
    return first.toLocaleDateString([], {
      weekday: 'long',
      day: 'numeric',
      month: 'long',
      year: 'numeric',
    })
  }
  const sameMonth =
    first.getMonth() === last.getMonth() &&
    first.getFullYear() === last.getFullYear()
  const f = first.toLocaleDateString([], { day: 'numeric', month: 'short' })
  const l = last.toLocaleDateString([], {
    day: 'numeric',
    month: 'short',
    year: 'numeric',
  })
  return sameMonth
    ? `${first.getDate()}–${last.getDate()} ${last.toLocaleDateString([], { month: 'long', year: 'numeric' })}`
    : `${f} – ${l}`
}

// The toolbar title broken into individually-clickable pieces, so the
// month and year can each open their own picker while the day part opens
// the mini-month day picker. Cross-month week/3-day ranges embed both
// month names in the day segment instead of repeating one in the month
// slot.
export interface TitleSegments {
  days?: string
  month?: string
  year?: string
}

export function titleSegments(
  view: CalView,
  anchor: Date,
): TitleSegments {
  if (view === 'year') return { year: String(anchor.getFullYear()) }
  if (view === 'month') {
    return {
      month: anchor.toLocaleDateString([], { month: 'long' }),
      year: String(anchor.getFullYear()),
    }
  }
  if (view === 'day') {
    return {
      days: `${anchor.toLocaleDateString([], { weekday: 'short' })} ${anchor.getDate()}`,
      month: anchor.toLocaleDateString([], { month: 'long' }),
      year: String(anchor.getFullYear()),
    }
  }
  const { days } = viewDayRange(view, anchor)
  const first = days[0]
  const last = days[days.length - 1]
  const crossesMonth =
    first.getMonth() !== last.getMonth() ||
    first.getFullYear() !== last.getFullYear()
  if (!crossesMonth) {
    return {
      days: `${first.getDate()}–${last.getDate()}`,
      month: last.toLocaleDateString([], { month: 'long' }),
      year: String(last.getFullYear()),
    }
  }
  return {
    days: `${first.getDate()} ${first.toLocaleDateString([], { month: 'short' })} – ${last.getDate()} ${last.toLocaleDateString([], { month: 'short' })}`,
    year: String(last.getFullYear()),
  }
}

// ISO date helpers — "YYYY-MM-DD" ⇄ Date, the canonical value the date
// fields carry.
export function pad2(n: number): string {
  return String(n).padStart(2, '0')
}

export function toIsoDate(d: Date): string {
  return `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())}`
}

export function fromIsoDate(s: string): Date | null {
  const m = s.match(/^(\d{4})-(\d{2})-(\d{2})$/)
  if (!m) return null
  const d = new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3]))
  return Number.isNaN(d.getTime()) ? null : d
}

// ---- Flexible typed-date parsing (DateField) ------------------------------
// Strict construction — rejects month/day overflow (Feb 31, month 13, …).
export function mkDate(y: number, m: number, d: number): Date | null {
  if (m < 1 || m > 12 || d < 1) return null
  const dt = new Date(y, m - 1, d)
  if (dt.getMonth() !== m - 1 || dt.getDate() !== d) return null
  return dt
}

// 8-digit runs. Day-first (DDMMYYYY) is the fast-typing path; when that
// reading is impossible (e.g. "20261014" has no month 26) fall back to
// YYYYMMDD.
export function parseDigits8(t: string): Date | null {
  return (
    mkDate(Number(t.slice(4, 8)), Number(t.slice(2, 4)), Number(t.slice(0, 2))) ??
    mkDate(Number(t.slice(0, 4)), Number(t.slice(4, 6)), Number(t.slice(6, 8)))
  )
}

// Full, unambiguous dates (used by Enter): ISO YYYY-MM-DD, 8-digit runs,
// and D.M.YYYY (day-first, month-first fallback via validity).
export function parseFullDate(s: string): Date | null {
  const t = s.trim()
  if (!t) return null
  let m = /^(\d{4})-(\d{1,2})-(\d{1,2})$/.exec(t)
  if (m) return mkDate(Number(m[1]), Number(m[2]), Number(m[3]))
  if (/^\d{8}$/.test(t)) return parseDigits8(t)
  m = /^(\d{1,2})[./-](\d{1,2})[./-](\d{4})$/.exec(t)
  if (m) {
    return (
      mkDate(Number(m[3]), Number(m[2]), Number(m[1])) ??
      mkDate(Number(m[3]), Number(m[1]), Number(m[2]))
    )
  }
  return null
}

// Adds the pass-through formats honoured on Enter/blur: 6-digit DDMMYY
// and D.M.YY (both expanded into this century).
export function parseLenientDate(s: string): Date | null {
  const full = parseFullDate(s)
  if (full) return full
  const t = s.trim()
  let m = /^(\d{6})$/.exec(t)
  if (m) {
    return mkDate(
      2000 + Number(t.slice(4, 6)),
      Number(t.slice(2, 4)),
      Number(t.slice(0, 2)),
    )
  }
  m = /^(\d{1,2})[./-](\d{1,2})[./-](\d{2})$/.exec(t)
  if (m) {
    return mkDate(2000 + Number(m[3]), Number(m[2]), Number(m[1]))
  }
  return null
}

// Whole calendar days between two instants (DST-safe via round).
function dayDiff(from: Date, to: Date): number {
  return Math.round(
    (startOfDay(to).getTime() - startOfDay(from).getTime()) / MS_DAY,
  )
}

// An event is rendered as a spanning bar (rather than an inline chip) when
// it's all-day or it touches more than one calendar day.
export function isBarEvent(ev: VEvent): boolean {
  if (ev.allDay) return true
  if (!ev.start || !ev.end) return false
  // DTEND is the end instant for timed events; the last *touched* day is
  // the day containing end-1ms (so 23:00→00:00 stays single-day).
  return dayDiff(ev.start, new Date(ev.end.getTime() - 1)) > 0
}

// Inclusive [firstDay, lastDay] (start-of-day) a bar event covers.
function barDayRange(ev: VEvent): [Date, Date] | null {
  if (!ev.start) return null
  const first = startOfDay(ev.start)
  if (ev.allDay) {
    // DTEND exclusive: last day = end - 1 day (min: the start day).
    const end = ev.end ?? new Date(ev.start.getTime() + MS_DAY)
    const last = startOfDay(new Date(end.getTime() - MS_DAY))
    return [first, last < first ? first : last]
  }
  const end = ev.end && ev.end > ev.start ? ev.end : ev.start
  return [first, startOfDay(new Date(end.getTime() - 1))]
}

export interface EventSegment {
  item: EventItem
  startIdx: number
  endIdx: number
  lane: number
  continuesLeft: boolean
  continuesRight: boolean
}

// Pack bar events into horizontal segments over a contiguous row of days
// (a month week, or a time-grid all-day row), assigning non-overlapping
// lanes greedily. Longer bars get lower lanes.
export function layoutBars(
  rowDays: Date[],
  events: EventItem[],
): { segments: EventSegment[]; laneCount: number } {
  if (rowDays.length === 0) return { segments: [], laneCount: 0 }
  const rowStart = rowDays[0]
  const lastIdx = rowDays.length - 1
  const rowEnd = rowDays[lastIdx]

  const prelim: Omit<EventSegment, 'lane'>[] = []
  for (const item of events) {
    if (!isBarEvent(item.event)) continue
    const range = barDayRange(item.event)
    if (!range) continue
    const [first, last] = range
    if (last < rowStart || first > rowEnd) continue
    const startIdx = Math.max(0, Math.min(lastIdx, dayDiff(rowStart, first)))
    const endIdx = Math.max(0, Math.min(lastIdx, dayDiff(rowStart, last)))
    prelim.push({
      item,
      startIdx,
      endIdx,
      continuesLeft: first < rowStart,
      continuesRight: last > rowEnd,
    })
  }

  prelim.sort(
    (a, b) =>
      a.startIdx - b.startIdx ||
      b.endIdx - b.startIdx - (a.endIdx - a.startIdx) ||
      (a.item.event.start?.getTime() ?? 0) -
        (b.item.event.start?.getTime() ?? 0),
  )

  const laneEnds: number[] = [] // last occupied column per lane
  const segments: EventSegment[] = []
  for (const p of prelim) {
    let lane = laneEnds.findIndex((end) => end < p.startIdx)
    if (lane === -1) {
      lane = laneEnds.length
      laneEnds.push(p.endIdx)
    } else {
      laneEnds[lane] = p.endIdx
    }
    segments.push({ ...p, lane })
  }
  return { segments, laneCount: laneEnds.length }
}

// Parse an iCalendar DATE / DATE-TIME value (VTODO due, etc.) to a JS Date.
// Handles "YYYYMMDD", "YYYYMMDDTHHMMSS" (floating/local) and a trailing
// "Z" (UTC). Falls back to Date() parsing, returns null if unusable.
export function parseICalDate(s: string): Date | null {
  const m = /^(\d{4})(\d{2})(\d{2})(?:T(\d{2})(\d{2})(\d{2})(Z)?)?$/.exec(
    s.trim(),
  )
  if (!m) {
    const d = new Date(s)
    return Number.isNaN(d.getTime()) ? null : d
  }
  const [, y, mo, d, h, mi, sec, z] = m
  if (h === undefined) return new Date(+y, +mo - 1, +d)
  if (z) return new Date(Date.UTC(+y, +mo - 1, +d, +h, +mi, +sec))
  return new Date(+y, +mo - 1, +d, +h, +mi, +sec)
}
