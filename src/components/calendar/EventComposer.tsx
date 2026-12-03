import { useEffect, useMemo, useRef, useState } from 'react'
import type { CollectionInfo, EventItem } from '../../types'
import type { NewVEventArgs, VAlarmInput, VEventPatch } from '../../services/vevent'
import {
  type WallTime,
  eventWallOfRender,
  instantFromWall,
  resolveZoneInput,
} from '../../services/times'
import { ZonePicker } from './ZonePicker'
import { ConfirmModal } from '../ConfirmModal'
import { DateField } from '../DateField'
import { AppIcon } from '../AppIcon'
import { useUndoableValue } from '../../hooks/useUndoableValue'
import { registerUnsavedGuard } from '../../services/unsavedGuard'
import {
  type CustomFreq,
  type CustomRrule,
  type RepeatPreset,
  type Weekday,
  MONTH_POSITIONS,
  WEEKDAYS,
  customSupportsRrule,
  detectPreset,
  emptyCustomRrule,
  ordinalLabel,
  parseRruleToCustom,
  serializeCustomRrule,
} from '../../services/rrule'

// Shared styling for the small multi-select toggle pills used by the
// custom-recurrence weekday / position pickers.
function togglePill(on: boolean): string {
  return `min-h-9 min-w-[2.4rem] rounded-md border px-2 text-sm transition-colors ${
    on
      ? 'border-accent/60 bg-accent-soft text-text'
      : 'border-border bg-bg text-text-muted hover:border-border-strong hover:text-text'
  }`
}

// Persisted composer size. The event editor is an in-app overlay, not a
// real OS window, so "resize" means dragging its corner. Remembering the
// size locally makes every future new/edit dialog open at the user's
// preferred dimensions.
const COMPOSER_SIZE_KEY = 'ete-sthetic.eventComposer.size'
const COMPOSER_MIN_W = 340
const COMPOSER_MIN_H = 360
const COMPOSER_PAD = 16

interface ComposerSize {
  w: number
  h: number
}

function clampComposerSize(w: number, h: number): ComposerSize {
  const maxW = Math.max(COMPOSER_MIN_W, window.innerWidth - COMPOSER_PAD * 2)
  const maxH = Math.max(COMPOSER_MIN_H, window.innerHeight - COMPOSER_PAD * 2)
  return {
    w: Math.round(Math.min(maxW, Math.max(COMPOSER_MIN_W, w))),
    h: Math.round(Math.min(maxH, Math.max(COMPOSER_MIN_H, h))),
  }
}

function readComposerSize(): ComposerSize | null {
  try {
    const raw = localStorage.getItem(COMPOSER_SIZE_KEY)
    if (!raw) return null
    const parsed = JSON.parse(raw) as Partial<ComposerSize>
    if (
      typeof parsed.w !== 'number' ||
      typeof parsed.h !== 'number' ||
      !Number.isFinite(parsed.w) ||
      !Number.isFinite(parsed.h)
    ) {
      return null
    }
    return clampComposerSize(parsed.w, parsed.h)
  } catch {
    return null
  }
}

function writeComposerSize(size: ComposerSize): void {
  try {
    localStorage.setItem(COMPOSER_SIZE_KEY, JSON.stringify(size))
  } catch {
    // Non-fatal — the size just won't persist across launches.
  }
}

function pad(n: number): string {
  return String(n).padStart(2, '0')
}
function toDateInput(d: Date): string {
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`
}
function toTimeInput(d: Date): string {
  return `${pad(d.getHours())}:${pad(d.getMinutes())}`
}
// Parse the native <input type=date|time> values back into a local Date.
function fromInputs(date: string, time: string): Date {
  const [y, mo, d] = date.split('-').map(Number)
  const [h, mi] = time ? time.split(':').map(Number) : [0, 0]
  return new Date(y, (mo ?? 1) - 1, d ?? 1, h ?? 0, mi ?? 0, 0, 0)
}

// Wall-clock fields of a local Date (the composer's inputs are wall
// times in the selected zone).
function dateToWall(d: Date): WallTime {
  return {
    y: d.getFullYear(),
    m: d.getMonth() + 1,
    d: d.getDate(),
    h: d.getHours(),
    min: d.getMinutes(),
    s: 0,
  }
}

// Reminder offsets offered in the drop-down, in seconds before DTSTART.
// A negative signed value. Order matches "soonest before → furthest before".
const REMINDER_PRESETS: { value: number; label: string }[] = [
  { value: 0, label: 'At start' },
  { value: 5 * 60, label: '5 minutes before' },
  { value: 10 * 60, label: '10 minutes before' },
  { value: 15 * 60, label: '15 minutes before' },
  { value: 30 * 60, label: '30 minutes before' },
  { value: 60 * 60, label: '1 hour before' },
  { value: 2 * 60 * 60, label: '2 hours before' },
  { value: 24 * 60 * 60, label: '1 day before' },
  { value: 7 * 24 * 60 * 60, label: '1 week before' },
]

// One editable reminder row with a stable id, so adding/removing rows
// doesn't make React reuse a sibling's local custom-mode state.
interface ReminderEntry {
  id: number
  seconds: number
}
let reminderIdSeq = 0
function newReminderEntry(seconds: number): ReminderEntry {
  return { id: reminderIdSeq++, seconds }
}

// The signed offset (seconds from DTSTART) carried by a reminder row.
// Only start-relative DISPLAY alarms are editable here; absolute,
// end-relative, AUDIO and EMAIL alarms from imports round-trip verbatim
// (via passthroughAlarms) and aren't shown, so we never rewrite their
// action.
function reminderOffset(al: VAlarmInput): number | null {
  if ((al.action ?? 'DISPLAY').toUpperCase() !== 'DISPLAY') return null
  if (al.relSeconds == null || (al.relTo ?? 'start') !== 'start') return null
  return al.relSeconds
}

// Bump an "HH:MM" string by a positive or negative minute delta. Wraps
// inside [00:00, 24:00). Returns the original value if it doesn't parse.
function bumpTime(value: string, deltaMin: number): string {
  const m = value.match(/^(\d{1,2}):(\d{2})$/)
  if (!m) return value
  const total = Number(m[1]) * 60 + Number(m[2]) + deltaMin
  const wrapped = ((total % 1440) + 1440) % 1440
  return `${pad(Math.floor(wrapped / 60))}:${pad(wrapped % 60)}`
}

// Bump a "YYYY-MM-DD" string by a mix of days / months / years,
// respecting rollover. Month steps clamp the day to the last valid day
// of the resulting month (e.g. Jan 31 +1mo → Feb 28/29). Returns the
// original value if it doesn't parse.
function bumpDateBy(
  value: string,
  { days = 0, months = 0, years = 0 }: { days?: number; months?: number; years?: number },
): string {
  const m = value.match(/^(\d{4})-(\d{2})-(\d{2})$/)
  if (!m) return value
  const d = new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3]))
  if (years) d.setFullYear(d.getFullYear() + years)
  if (months) {
    const targetDay = d.getDate()
    d.setDate(1)
    d.setMonth(d.getMonth() + months)
    const lastDay = new Date(d.getFullYear(), d.getMonth() + 1, 0).getDate()
    d.setDate(Math.min(targetDay, lastDay))
  }
  if (days) d.setDate(d.getDate() + days)
  return toDateInput(d)
}

// Larger-step modifier handlers for the date/time inputs. The native
// arrow-key default already does ±1 (minute or day, on the focused
// segment); modifiers take over for bigger jumps. The browser doesn't
// expose which date segment is focused, so month / year stepping is
// surfaced through dedicated Alt chords (which don't depend on the
// segment) rather than a custom segmented editor.
function handleTimeArrowMods(
  e: React.KeyboardEvent<HTMLInputElement>,
  value: string,
  onChange: (v: string) => void,
): void {
  if (e.key !== 'ArrowUp' && e.key !== 'ArrowDown') return
  if (!e.shiftKey && !e.ctrlKey && !e.metaKey) return
  if (!value) return
  e.preventDefault()
  const step = e.ctrlKey || e.metaKey ? 15 : 5
  const sign = e.key === 'ArrowUp' ? 1 : -1
  onChange(bumpTime(value, sign * step))
}

function handleDateArrowMods(
  e: React.KeyboardEvent<HTMLInputElement>,
  value: string,
  onChange: (v: string) => void,
): void {
  if (e.key !== 'ArrowUp' && e.key !== 'ArrowDown') return
  if (!e.shiftKey && !e.ctrlKey && !e.metaKey && !e.altKey) return
  if (!value) return
  e.preventDefault()
  const sign = e.key === 'ArrowUp' ? 1 : -1
  // Alt = month jump; Alt+Shift = year jump. These work no matter which
  // date segment the native input has focused.
  if (e.altKey) {
    onChange(
      e.shiftKey
        ? bumpDateBy(value, { years: sign })
        : bumpDateBy(value, { months: sign }),
    )
    return
  }
  // Shift = ±3 days, Ctrl/Cmd = ±7 days.
  const step = e.ctrlKey || e.metaKey ? 7 : 3
  onChange(bumpDateBy(value, { days: sign * step }))
}

export function EventComposer({
  date,
  defaultHour,
  initialStart,
  initialEnd,
  initialAllDay,
  editing,
  calendars,
  defaultCalUid,
  displayTz,
  saving,
  error,
  onCreate,
  onUpdate,
  onDelete,
  onClose,
  serverChanged,
  onReload,
}: {
  date: Date
  defaultHour?: number
  // Precise prefill for drag-create (overrides date/defaultHour).
  initialStart?: Date
  initialEnd?: Date
  // Open the composer with the all-day toggle pre-checked.
  initialAllDay?: boolean
  // When set, the composer is in edit mode for this event.
  editing?: EventItem
  calendars: CollectionInfo[]
  defaultCalUid: string
  // The zone the calendar grid renders in — also the default zone for
  // NEW events (where the user presumably is right now).
  displayTz: string
  saving: boolean
  error: string | null
  onCreate: (calUid: string, args: NewVEventArgs) => void
  onUpdate?: (patch: VEventPatch, calUid: string) => void
  onDelete?: () => void
  onClose: () => void
  // The event changed on the server while it was open here.
  serverChanged?: boolean
  onReload?: () => void
}) {
  const ev = editing?.event
  // Editing a tz-aware event: `ev` is the render item (display-zone
  // wall); the time inputs show the event's own zones. New events
  // start in the display zone; '' means floating (no zone).
  const initialTzid = ev ? (ev.tzid ?? '') : displayTz
  // DTEND's own zone, when the journey ends in another one ('' = same
  // as the start zone).
  const initialTzidEnd = ev ? (ev.tzidEnd ?? '') : ''
  const toWallDate = (render: Date, zone?: string): Date => {
    const z = zone ?? ev?.tzid
    if (!z) return render
    const w = eventWallOfRender(render, z, displayTz)
    return new Date(w.y, w.m - 1, w.d, w.h, w.min, w.s)
  }
  const start0 = ev?.start
    ? toWallDate(new Date(ev.start))
    : initialStart
      ? new Date(initialStart)
      : new Date(date)
  if (!ev?.start && !initialStart) start0.setHours(defaultHour ?? 9, 0, 0, 0)
  // Stored all-day DTEND is exclusive; show the inclusive last day.
  const end0 = ev?.end
    ? toWallDate(
        new Date(
          ev.allDay
            ? ev.end.getTime() - 24 * 60 * 60 * 1000
            : ev.end.getTime(),
        ),
        ev.tzidEnd ?? ev.tzid,
      )
    : initialEnd
      ? new Date(initialEnd)
      : new Date(start0.getTime() + 60 * 60 * 1000)

  const [calUid, setCalUid] = useState(defaultCalUid)
  const [summary, setSummary] = useState(ev?.summary ?? '')
  const [allDay, setAllDay] = useState(ev?.allDay ?? initialAllDay ?? false)
  const [startDate, setStartDate] = useState(toDateInput(start0))
  const [startTime, setStartTime] = useState(toTimeInput(start0))
  const [endDate, setEndDate] = useState(toDateInput(end0))
  const [endTime, setEndTime] = useState(toTimeInput(end0))
  // Wall-clock zone for the timed fields ('' = floating local time).
  const [tzid, setTzid] = useState<string>(initialTzid)
  // DTEND's own zone ('' = same as the start zone) — for journeys that
  // end in a different zone than they start in.
  const [tzidEnd, setTzidEnd] = useState<string>(initialTzidEnd)
  const [location, setLocation] = useState(ev?.location ?? '')
  const [description, setDescription] = useState(ev?.description ?? '')
  // Editable reminders. Only start-relative alarms are editable here;
  // any absolute / end-relative / EMAIL alarm carried by the source is
  // held aside in `passthroughAlarms` so saving a field edit doesn't
  // silently drop it (see alarmsForSave).
  const [reminders, setReminders] = useState<ReminderEntry[]>(() =>
    (ev?.alarms ?? [])
      .map(reminderOffset)
      .filter((s): s is number => s != null)
      .map((seconds) => newReminderEntry(seconds)),
  )
  const passthroughAlarms = useMemo<VAlarmInput[]>(
    () => (ev?.alarms ?? []).filter((al) => reminderOffset(al) == null),
    [ev],
  )
  const [repeat, setRepeat] = useState<RepeatPreset>(() =>
    detectPreset(ev?.rrule),
  )
  // True when the source event's RRULE is more complex than a preset.
  // The editor's surface supports FREQ + INTERVAL + BYDAY + COUNT/UNTIL;
  // anything outside that (BYMONTHDAY, BYSETPOS, EXDATE, …) drops us
  // into a "preserve verbatim" mode where the dropdown still shows
  // "Custom" but Save sends `undefined` so the stored RRULE survives.
  const sourceHadCustomRrule = detectPreset(ev?.rrule) === 'custom'
  const sourceCustomEditable = !!(
    ev?.rrule && customSupportsRrule(ev.rrule)
  )

  const [customRrule, setCustomRrule] = useState<CustomRrule>(() => {
    if (ev?.rrule && sourceCustomEditable) return parseRruleToCustom(ev.rrule)
    if (ev?.rrule) {
      // Source has a complex RRULE the editor can't fully express. Seed
      // the form with what we CAN parse — if the user explicitly edits
      // the form we'll replace; otherwise we leave the original alone.
      return parseRruleToCustom(ev.rrule)
    }
    return emptyCustomRrule()
  })
  // Tracks whether the user has touched the custom editor since the
  // composer mounted. Combined with `sourceCustomEditable` it decides
  // whether to emit the freshly-serialised RRULE or preserve the
  // original verbatim. Mutating the form turns this on; switching
  // repeat presets resets it.
  const [customDirty, setCustomDirty] = useState(false)
  const updateCustom = (patch: Partial<CustomRrule>) => {
    setCustomDirty(true)
    setCustomRrule((c) => ({ ...c, ...patch }))
  }
  const toggleByday = (w: Weekday) => {
    setCustomDirty(true)
    setCustomRrule((c) => {
      const next = new Set(c.byday)
      if (next.has(w)) next.delete(w)
      else next.add(w)
      return { ...c, byday: next }
    })
  }
  const [localErr, setLocalErr] = useState<string | null>(null)
  // Shows the "discard unsaved changes?" guard before an accidental close.
  const [confirmClose, setConfirmClose] = useState(false)
  // The form's values at mount — captured once (lazy init) so we can tell
  // whether the user actually changed anything before warning on close.
  const [initial] = useState(() => ({
    calUid: defaultCalUid,
    summary: ev?.summary ?? '',
    allDay: ev?.allDay ?? initialAllDay ?? false,
    startDate: toDateInput(start0),
    startTime: toTimeInput(start0),
    endDate: toDateInput(end0),
    endTime: toTimeInput(end0),
    tzid: initialTzid,
    tzidEnd: initialTzidEnd,
    location: ev?.location ?? '',
    description: ev?.description ?? '',
    repeat: detectPreset(ev?.rrule),
    reminders: (ev?.alarms ?? [])
      .map(reminderOffset)
      .filter((s): s is number => s != null)
      .join(','),
  }))
  // Undo/redo for the free-text fields — controlled inputs lose the
  // browser's native Ctrl+Z, so clearing a title (or a whole description)
  // and undoing wouldn't bring it back.
  const summaryUndo = useUndoableValue(summary, setSummary)
  const locationUndo = useUndoableValue(location, setLocation)
  const descriptionUndo = useUndoableValue(description, setDescription)
  const titleRef = useRef<HTMLInputElement>(null)
  // Latest submit() / requestClose(), so the window keydown effect can fire
  // Ctrl/Cmd+Enter and Escape without re-subscribing on every render.
  const submitRef = useRef<() => void>(() => {})
  const requestCloseRef = useRef<() => void>(() => {})

  useEffect(() => {
    titleRef.current?.focus()
  }, [])

  useEffect(() => {
    const h = (e: KeyboardEvent) => {
      // While the discard-confirm is up, it owns the keyboard.
      if (confirmClose) return
      // A date popover (start / end / until fields) is open: it owns
      // plain Enter and Escape itself, so don't submit or tear down the
      // composer underneath it.
      if (document.querySelector('[data-date-popover]')) return
      // Ctrl/Cmd+Enter confirms the event (create or save) from anywhere in
      // the form — on success the parent closes the composer back to the
      // calendar.
      if ((e.ctrlKey || e.metaKey) && e.key === 'Enter') {
        e.preventDefault()
        submitRef.current()
        return
      }
      if (e.key === 'Escape') {
        e.preventDefault()
        // Warns first when there are unsaved edits (an easy mis-Escape).
        requestCloseRef.current()
      }
    }
    window.addEventListener('keydown', h)
    return () => window.removeEventListener('keydown', h)
  }, [confirmClose])

  // Reminders to persist: the editable start-relative rows plus any
  // source alarms the composer couldn't present (absolute / end-relative),
  // so those survive a plain field edit instead of being dropped.
  const alarmsForSave = useMemo<VAlarmInput[]>(
    () => [
      ...reminders.map((r) => ({ relSeconds: r.seconds })),
      ...passthroughAlarms,
    ],
    [reminders, passthroughAlarms],
  )

  // Returns true when the event passed validation and was handed off to
  // onCreate/onUpdate; false when a validation error blocked it (so callers
  // like the module-switch guard know the save didn't happen).
  const submit = (): boolean => {
    if (!summary.trim()) {
      setLocalErr('Title is required.')
      return false
    }
    const start = fromInputs(startDate, allDay ? '00:00' : startTime)
    let end = fromInputs(endDate, allDay ? '00:00' : endTime)
    if (allDay) {
      // DTEND is exclusive — make it the day after the last day.
      end = new Date(end.getTime() + 24 * 60 * 60 * 1000)
    }
    // Zones for the timed fields: the typed wall times are read in the
    // selected zones ('' = floating, stored verbatim). Anything else is
    // an absolute instant the server stores as DTSTART;TZID=<zone>.
    // Free text may be an alias ("Seattle", "PST", "UTC+02:00 (fixed)"),
    // resolved to its canonical zone. The end may live in its own zone
    // (journeys): its wall time is read there.
    const tz = tzid.trim()
    const tzResolved = tz ? resolveZoneInput(tz) : null
    if (!allDay && tz && !tzResolved) {
      setLocalErr(`Unknown timezone "${tz}".`)
      return false
    }
    const tzEnd = tzidEnd.trim()
    const tzEndResolved = tzEnd ? resolveZoneInput(tzEnd) : null
    if (!allDay && tzEnd && !tzEndResolved) {
      setLocalErr(`Unknown end timezone "${tzEnd}".`)
      return false
    }
    const tzOut = !allDay && tzResolved ? tzResolved : null
    const tzEndOut = !allDay && tzEndResolved ? tzEndResolved : null
    const trueStart = tzOut
      ? instantFromWall(dateToWall(start), tzOut)
      : start
    const trueEnd = tzEndOut
      ? instantFromWall(dateToWall(end), tzEndOut)
      : tzOut
        ? instantFromWall(dateToWall(end), tzOut)
        : end
    // With different start/end zones the wall comparison is
    // meaningless — validate the converted instants.
    if (trueEnd.getTime() <= trueStart.getTime() && !allDay) {
      setLocalErr('End must be after start.')
      return false
    }
    // The patch carries a zone only when it changed (undefined =
    // keep the stored zone); a start/end rewrite reuses it either way.
    const tzChanged = initial.tzid.trim() !== tzid.trim()
    const tzEndChanged = initial.tzidEnd.trim() !== tzidEnd.trim()
    setLocalErr(null)
    // Translate the "Repeats" dropdown back into an RRULE string. On
    // create, we either emit an RRULE or omit the field. On edit, the
    // patch field uses null to mean "remove" and undefined to mean
    // "leave whatever was there alone" — that's what lets the user
    // keep a complex BYDAY/COUNT RRULE the dropdown can't represent
    // (Custom stays selected, we send undefined, vevent.ts skips the
    // property entirely).
    // Custom mode emits the freshly-serialised RRULE when the user has
    // actually touched the form OR when the source RRULE was within
    // the editor's expressible subset (so re-saving without edits
    // re-emits an equivalent string). When the source had something
    // the editor can't express AND the user hasn't touched the form,
    // we send `undefined` to leave the stored RRULE alone.
    const customOut =
      customDirty || sourceCustomEditable
        ? serializeCustomRrule(customRrule)
        : undefined
    const presetToRrule: Record<RepeatPreset, string | null | undefined> = {
      none: null,
      daily: 'FREQ=DAILY',
      weekly: 'FREQ=WEEKLY',
      monthly: 'FREQ=MONTHLY',
      yearly: 'FREQ=YEARLY',
      custom: customOut,
    }
    if (editing && onUpdate) {
      onUpdate(
        {
          summary: summary.trim(),
          start: trueStart,
          end: trueEnd,
          allDay,
          tzid: tzChanged ? tzOut : undefined,
          tzidEnd: tzEndChanged ? tzEndOut : undefined,
          location: location.trim() || null,
          description: description.trim() || null,
          rrule: presetToRrule[repeat],
          alarms: alarmsForSave,
        },
        calUid,
      )
    } else {
      onCreate(calUid, {
        summary: summary.trim(),
        start: trueStart,
        end: trueEnd,
        allDay,
        tzid: tzOut ?? undefined,
        tzidEnd: tzEndOut ?? undefined,
        location: location.trim() || undefined,
        description: description.trim() || undefined,
        rrule: presetToRrule[repeat] ?? undefined,
        alarms: alarmsForSave.length > 0 ? alarmsForSave : undefined,
      })
    }
    return true
  }

  // Did the user actually change anything since mount? `customDirty`
  // covers the custom-RRULE sub-editor (no single value to diff).
  const isDirty = () =>
    calUid !== initial.calUid ||
    summary !== initial.summary ||
    allDay !== initial.allDay ||
    startDate !== initial.startDate ||
    startTime !== initial.startTime ||
    endDate !== initial.endDate ||
    endTime !== initial.endTime ||
    tzid.trim() !== initial.tzid.trim() ||
    tzidEnd.trim() !== initial.tzidEnd.trim() ||
    location !== initial.location ||
    description !== initial.description ||
    repeat !== initial.repeat ||
    reminders.map((r) => r.seconds).join(',') !== initial.reminders ||
    customDirty

  // Every dismissal path (Esc, backdrop click, Cancel) funnels here: warn
  // before throwing away real edits, but close straight away when the form
  // is untouched so an accidental tap doesn't cost a confirm click.
  const requestClose = () => {
    if (isDirty()) setConfirmClose(true)
    else onClose()
  }

  // Register as the active unsaved-changes guard so a module switch prompts
  // to save/discard this in-progress event instead of dropping it. The ref
  // is refreshed each render so the (stable) registered guard always calls
  // the latest isDirty/submit/onClose.
  const guardRef = useRef<{
    isDirty: () => boolean
    save: () => boolean
    discard: () => void
  }>({
    isDirty: () => false,
    save: () => true,
    discard: () => {},
  })
  useEffect(() => {
    submitRef.current = submit
    requestCloseRef.current = requestClose
    guardRef.current = { isDirty, save: submit, discard: onClose }
  })
  useEffect(() => {
    return registerUnsavedGuard({
      kind: 'event',
      isDirty: () => guardRef.current.isDirty(),
      save: () => guardRef.current.save(),
      discard: () => guardRef.current.discard(),
    })
  }, [])

  // True only when a mouse press STARTED on the backdrop itself. Guards the
  // click-outside-to-close so a text selection that begins inside a field
  // and releases over the backdrop doesn't count as a dismiss click.
  const backdropDownRef = useRef(false)

  const field = 'min-h-9 w-full rounded-md border border-border bg-bg px-2 py-1.5 text-sm text-text outline-none focus:border-accent'

  // Resizable event dialog. The size is persisted on pointer-up and reused
  // for every subsequent composer (new or edit).
  const [composerSize, setComposerSize] = useState<ComposerSize | null>(
    readComposerSize,
  )
  const dialogRef = useRef<HTMLDivElement>(null)
  const resizeDrag = useRef<{
    startX: number
    startY: number
    startW: number
    startH: number
  } | null>(null)

  function beginResize(e: React.PointerEvent<HTMLDivElement>) {
    if (e.button !== 0) return
    const el = dialogRef.current
    if (!el) return
    e.preventDefault()
    const rect = el.getBoundingClientRect()
    resizeDrag.current = {
      startX: e.clientX,
      startY: e.clientY,
      startW: rect.width,
      startH: rect.height,
    }
    // Pin the currently rendered size so the first pixel of drag doesn't
    // jump to the unclamped stored value.
    setComposerSize(clampComposerSize(rect.width, rect.height))
    e.currentTarget.setPointerCapture(e.pointerId)
  }

  function moveResize(e: React.PointerEvent<HTMLDivElement>) {
    const d = resizeDrag.current
    if (!d) return
    setComposerSize(
      clampComposerSize(
        d.startW + (e.clientX - d.startX),
        d.startH + (e.clientY - d.startY),
      ),
    )
  }

  function endResize(e: React.PointerEvent<HTMLDivElement>) {
    if (!resizeDrag.current) return
    resizeDrag.current = null
    if (e.currentTarget.hasPointerCapture(e.pointerId)) {
      e.currentTarget.releasePointerCapture(e.pointerId)
    }
    const el = dialogRef.current
    if (el) {
      const rect = el.getBoundingClientRect()
      writeComposerSize(clampComposerSize(rect.width, rect.height))
    }
  }

  // Keep a remembered size inside the viewport when the window shrinks.
  const hasComposerSize = composerSize !== null
  useEffect(() => {
    if (!hasComposerSize) return
    const onResize = () => {
      setComposerSize((s) => (s ? clampComposerSize(s.w, s.h) : s))
    }
    window.addEventListener('resize', onResize)
    return () => window.removeEventListener('resize', onResize)
  }, [hasComposerSize])

  return (
    <>
    <div
      role="dialog"
      aria-modal="true"
      aria-label="New event"
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 px-4"
      onMouseDown={(e) => {
        backdropDownRef.current = e.target === e.currentTarget
      }}
      onClick={(e) => {
        // Only a click that both started and ended on the backdrop dismisses.
        if (e.target === e.currentTarget && backdropDownRef.current) {
          requestClose()
        }
      }}
    >
      <div
        ref={dialogRef}
        className="relative flex max-h-[calc(100vh-2rem)] w-full max-w-lg flex-col rounded-lg border border-border bg-surface p-5 shadow-xl"
        style={
          composerSize
            ? {
                width: composerSize.w,
                height: composerSize.h,
                maxWidth: 'calc(100vw - 2rem)',
              }
            : undefined
        }
        onClick={(e) => e.stopPropagation()}
      >
        <div className="min-h-0 flex-1 overflow-y-auto pr-1">
        <h3 className="mb-4 text-sm font-semibold text-text">
          {editing ? 'Edit event' : 'New event'}
        </h3>

        {serverChanged && (
          <div className="mb-3 flex items-center gap-2 rounded-md border border-danger/50 bg-danger/10 px-3 py-2 text-xs text-danger">
            <span className="min-w-0 flex-1">
              This event changed on the server while you had it open.
              Saving will prompt to resolve the conflict.
            </span>
            {onReload && (
              <button
                type="button"
                onClick={onReload}
                className="shrink-0 rounded border border-danger/50 px-2 py-0.5 hover:bg-danger/20"
              >
                Discard &amp; reload
              </button>
            )}
          </div>
        )}

        <div className="space-y-3">
          <input
            ref={titleRef}
            spellCheck
            value={summary}
            onChange={(e) => summaryUndo.onChange(e.target.value)}
            onKeyDown={summaryUndo.onKeyDown}
            placeholder="Title"
            className={field}
          />

          <div className="flex items-center gap-3">
            <CalendarSelect
              value={calUid}
              calendars={calendars}
              onChange={setCalUid}
              title={editing ? 'Change calendar to move this event' : undefined}
            />
            <label className="flex shrink-0 items-center gap-1.5 text-sm text-text-muted">
              <input
                type="checkbox"
                checked={allDay}
                onChange={(e) => setAllDay(e.target.checked)}
                onKeyDown={(e) => {
                  // Enter toggles like Space does (native checkboxes
                  // only answer Space); the global Ctrl/Cmd+Enter
                  // submit passes through untouched.
                  if (e.key === 'Enter' && !e.ctrlKey && !e.metaKey) {
                    e.preventDefault()
                    setAllDay(!allDay)
                  }
                }}
              />
              All day
            </label>
          </div>

          <div className="grid grid-cols-2 gap-2">
            <div>
              <div className="mb-1 text-sm text-text-faint">Start</div>
              <DateField
                value={startDate}
                onChange={setStartDate}
                onKeyMods={(e) => handleDateArrowMods(e, startDate, setStartDate)}
                className={field}
                buttonClassName="h-9 w-9"
              />
              {!allDay && (
                <input
                  type="time"
                  value={startTime}
                  onChange={(e) => setStartTime(e.target.value)}
                  onKeyDown={(e) =>
                    handleTimeArrowMods(e, startTime, setStartTime)
                  }
                  title="Shift+↑/↓ jumps 5 min · Ctrl/Cmd+↑/↓ jumps 15 min"
                  className={`${field} mt-1`}
                />
              )}
            </div>
            <div>
              <div className="mb-1 text-sm text-text-faint">End</div>
              <DateField
                value={endDate}
                onChange={setEndDate}
                onKeyMods={(e) => handleDateArrowMods(e, endDate, setEndDate)}
                className={field}
                buttonClassName="h-9 w-9"
              />
              {!allDay && (
                <input
                  type="time"
                  value={endTime}
                  onChange={(e) => setEndTime(e.target.value)}
                  onKeyDown={(e) =>
                    handleTimeArrowMods(e, endTime, setEndTime)
                  }
                  title="Shift+↑/↓ jumps 5 min · Ctrl/Cmd+↑/↓ jumps 15 min"
                  className={`${field} mt-1`}
                />
              )}
            </div>
          </div>

          {!allDay && (
            <div>
              <div className="mb-1 text-sm text-text-faint">
                Timezone
              </div>
              <ZonePicker
                value={tzid}
                onChange={setTzid}
                placeholder="Empty = local time, no timezone"
                ariaLabel="Event timezone"
                className={field}
              />
              <div className="mb-1 mt-2 text-sm text-text-faint">
                End timezone
              </div>
              <ZonePicker
                value={tzidEnd}
                onChange={setTzidEnd}
                placeholder="Same as start"
                ariaLabel="End timezone"
                className={field}
              />
              <p className="mt-1 text-[11px] text-text-faint">
                {(() => {
                  const t = tzid.trim()
                  const te = tzidEnd.trim()
                  const tRes = t ? resolveZoneInput(t) : null
                  const teRes = te ? resolveZoneInput(te) : null
                  if (te && !teRes)
                    return <>Unknown end timezone — pick one from the list.</>
                  if (!t) {
                    return te
                      ? <>Starts floating; ends in {teRes}.</>
                      : <>
                          No timezone: the wall times are stored as-is
                          (floating), shown the same in every zone.
                        </>
                  }
                  if (!tRes) return <>Unknown timezone — pick one from the list.</>
                  if (!te) return <>Times are wall-clock in {tRes}</>
                  return (
                    <>
                      Starts in {tRes} · ends in {teRes}
                    </>
                  )
                })()}
              </p>
            </div>
          )}

          <label className="flex items-center gap-2 text-sm text-text-muted">
            <span className="shrink-0">Repeats</span>
            <select
              value={repeat}
              onChange={(e) => {
                const next = e.target.value as RepeatPreset
                setRepeat(next)
                // Leaving Custom mode resets the dirty flag so jumping
                // back to it doesn't accidentally overwrite a preserved
                // complex RRULE with a half-edited subset.
                if (next !== 'custom') setCustomDirty(false)
              }}
              aria-label="Repeat frequency"
              className={field}
            >
              <option value="none">Does not repeat</option>
              <option value="daily">Daily</option>
              <option value="weekly">Weekly</option>
              <option value="monthly">Monthly</option>
              <option value="yearly">Yearly</option>
              <option value="custom">
                {sourceHadCustomRrule && !sourceCustomEditable
                  ? 'Custom (preserved)'
                  : 'Custom…'}
              </option>
            </select>
          </label>
          {repeat === 'custom' && (
            <CustomRruleBlock
              value={customRrule}
              onChange={updateCustom}
              onToggleByday={toggleByday}
              preserveOnly={
                sourceHadCustomRrule && !sourceCustomEditable && !customDirty
              }
            />
          )}

          <div>
            <div className="mb-1 flex items-center gap-2 text-sm text-text-muted">
              <span className="shrink-0">Reminders</span>
              <button
                type="button"
                onClick={() =>
                  setReminders((r) => [...r, newReminderEntry(-10 * 60)])
                }
                className="ml-auto min-h-9 rounded-md border border-border px-2 text-sm text-text-muted hover:border-border-strong hover:text-text"
              >
                + Add reminder
              </button>
            </div>
            {reminders.length === 0 ? (
              <p className="text-[11px] text-text-faint">
                No reminder. Notifications fire while the app is running.
              </p>
            ) : (
              <div className="space-y-1.5">
                {reminders.map((r) => (
                  <ReminderRow
                    key={r.id}
                    seconds={r.seconds}
                    initialCustom={!REMINDER_PRESETS.some(
                      (p) => p.value === -r.seconds,
                    )}
                    onChange={(v) =>
                      setReminders((list) =>
                        list.map((e) =>
                          e.id === r.id ? { ...e, seconds: v } : e,
                        ),
                      )
                    }
                    onRemove={() =>
                      setReminders((list) =>
                        list.filter((e) => e.id !== r.id),
                      )
                    }
                  />
                ))}
              </div>
            )}
          </div>

          <input
            value={location}
            onChange={(e) => locationUndo.onChange(e.target.value)}
            onKeyDown={locationUndo.onKeyDown}
            placeholder="Location (optional)"
            className={field}
          />
          <textarea
            spellCheck
            value={description}
            onChange={(e) => descriptionUndo.onChange(e.target.value)}
            onKeyDown={descriptionUndo.onKeyDown}
            placeholder="Description (optional)"
            rows={4}
            className={`${field} min-h-[6rem] resize-y`}
          />
        </div>

        {(localErr || error) && (
          <p className="mt-3 text-xs text-danger">{localErr || error}</p>
        )}
        </div>

        <div className="mt-5 flex items-center gap-2">
          {editing && onDelete && (
            <button
              type="button"
              onClick={onDelete}
              disabled={saving}
              className="min-h-9 rounded-md border border-border px-3 text-sm text-danger hover:border-danger disabled:opacity-50"
            >
              Delete
            </button>
          )}
          <button
            type="button"
            onClick={requestClose}
            className="ml-auto min-h-9 rounded-md border border-border px-3 text-sm text-text-muted hover:border-border-strong hover:text-text"
          >
            Cancel
          </button>
          <button
            type="button"
            onClick={submit}
            disabled={saving}
            title="Ctrl/Cmd+Enter"
            className="min-h-9 rounded-md bg-accent px-3 text-sm font-medium text-bg hover:opacity-90 disabled:opacity-50"
          >
            {saving ? 'Saving…' : editing ? 'Save' : 'Create'}
          </button>
        </div>

        <div
          role="separator"
          aria-label="Resize event window"
          title="Drag to resize"
          onPointerDown={beginResize}
          onPointerMove={moveResize}
          onPointerUp={endResize}
          onPointerCancel={endResize}
          className="absolute bottom-1 right-1 h-3.5 w-3.5 cursor-nwse-resize touch-none rounded-sm text-text-faint hover:text-text"
          style={{
            backgroundImage:
              'linear-gradient(135deg, transparent 0 45%, currentColor 45% 55%, transparent 55% 70%, currentColor 70% 80%, transparent 80%)',
          }}
        />
      </div>
    </div>
    {confirmClose && (
      <ConfirmModal
        title={editing ? 'Discard your changes?' : 'Discard this event?'}
        body="You have unsaved changes. Close without saving?"
        confirmLabel="Discard"
        cancelLabel="Keep editing"
        destructive
        onConfirm={onClose}
        onCancel={() => setConfirmClose(false)}
      />
    )}
    </>
  )
}

// Custom RRULE editor — appears beneath the "Repeats" dropdown when
// the user picks Custom. Surface stays small: frequency, interval,
// weekly weekday picker, and a Never / After N / Until DATE
// termination selector. More exotic forms (BYMONTHDAY, BYSETPOS,
// EXDATE) round-trip via the preserve-verbatim path — the dropdown
// label flips to "Custom (preserved)" and `preserveOnly` is true
// here, in which case we render an informational note instead of
// the editing controls.
function CustomRruleBlock({
  value,
  onChange,
  onToggleByday,
  preserveOnly,
}: {
  value: CustomRrule
  onChange: (patch: Partial<CustomRrule>) => void
  onToggleByday: (w: Weekday) => void
  preserveOnly: boolean
}) {
  const field =
    'min-h-9 rounded-md border border-border bg-bg px-2 text-sm text-text outline-none focus:border-accent'
  const DAY_LABELS: Record<Weekday, string> = {
    MO: 'Mon',
    TU: 'Tue',
    WE: 'Wed',
    TH: 'Thu',
    FR: 'Fri',
    SA: 'Sat',
    SU: 'Sun',
  }
  return (
    <div className="space-y-2 rounded-md border border-border bg-surface-2/50 p-2 text-sm text-text-muted">
      {preserveOnly && (
        <p className="text-[11px] text-text-faint">
          This event has a recurrence rule the editor can't fully
          express (e.g. monthly-by-weekday, BYMONTHDAY). Editing any
          field below will replace it with the new rule.
        </p>
      )}
      <div className="flex items-center gap-2">
        <span className="w-16 shrink-0 text-text-faint">Every</span>
        <input
          type="number"
          min={1}
          max={99}
          value={value.interval}
          onChange={(e) =>
            onChange({
              interval: Math.max(1, Math.floor(Number(e.target.value) || 1)),
            })
          }
          aria-label="Interval"
          className={`${field} w-16`}
        />
        <select
          value={value.freq}
          onChange={(e) =>
            onChange({ freq: e.target.value as CustomFreq })
          }
          aria-label="Frequency"
          className={`${field} flex-1`}
        >
          <option value="DAILY">
            {value.interval === 1 ? 'day' : 'days'}
          </option>
          <option value="WEEKLY">
            {value.interval === 1 ? 'week' : 'weeks'}
          </option>
          <option value="MONTHLY">
            {value.interval === 1 ? 'month' : 'months'}
          </option>
          <option value="YEARLY">
            {value.interval === 1 ? 'year' : 'years'}
          </option>
        </select>
      </div>

      {value.freq === 'WEEKLY' && (
        <div>
          <p className="mb-1 text-[10px] uppercase tracking-wider text-text-faint">
            On
          </p>
          <div className="flex flex-wrap gap-1">
            {WEEKDAYS.map((w) => {
              const on = value.byday.has(w)
              return (
                <button
                  key={w}
                  type="button"
                  onClick={() => onToggleByday(w)}
                  aria-pressed={on}
                  className={togglePill(on)}
                >
                  {DAY_LABELS[w]}
                </button>
              )
            })}
          </div>
          {value.byday.size === 0 && (
            <p className="mt-1 text-[10px] text-text-faint">
              No days picked — defaults to the event's own weekday.
            </p>
          )}
        </div>
      )}

      {value.freq === 'MONTHLY' && (
        <div className="space-y-1.5">
          <p className="text-[10px] uppercase tracking-wider text-text-faint">
            On
          </p>
          <label className="flex items-center gap-2">
            <input
              type="radio"
              checked={value.monthlyMode === 'day'}
              onChange={() => onChange({ monthlyMode: 'day' })}
              className="accent-current"
            />
            <span>Day</span>
            <select
              value={value.monthDay}
              onChange={(e) =>
                onChange({
                  monthlyMode: 'day',
                  monthDay: Number(e.target.value),
                })
              }
              aria-label="Day of month"
              className={`${field} w-20`}
            >
              {Array.from({ length: 31 }, (_, i) => i + 1).map((d) => (
                <option key={d} value={d}>
                  {d}
                </option>
              ))}
            </select>
            <span className="text-text-faint">of the month</span>
          </label>
          <label className="flex items-center gap-2">
            <input
              type="radio"
              checked={value.monthlyMode === 'weekday'}
              onChange={() => onChange({ monthlyMode: 'weekday' })}
              className="accent-current"
            />
            <span>On the…</span>
          </label>
          {value.monthlyMode === 'weekday' && (
            <div className="space-y-1.5 pl-6">
              <div className="flex flex-wrap gap-1">
                {MONTH_POSITIONS.map((p) => {
                  const on = value.monthPositions.has(p)
                  return (
                    <button
                      key={p}
                      type="button"
                      onClick={() => {
                        const next = new Set(value.monthPositions)
                        if (next.has(p)) next.delete(p)
                        else next.add(p)
                        if (next.size === 0) return // keep at least one
                        onChange({ monthlyMode: 'weekday', monthPositions: next })
                      }}
                      aria-pressed={on}
                      className={togglePill(on)}
                    >
                      {ordinalLabel(p)}
                    </button>
                  )
                })}
              </div>
              <div className="flex flex-wrap gap-1">
                {WEEKDAYS.map((w) => {
                  const on = value.monthWeekdays.has(w)
                  return (
                    <button
                      key={w}
                      type="button"
                      onClick={() => {
                        const next = new Set(value.monthWeekdays)
                        if (next.has(w)) next.delete(w)
                        else next.add(w)
                        if (next.size === 0) return // keep at least one
                        onChange({ monthlyMode: 'weekday', monthWeekdays: next })
                      }}
                      aria-pressed={on}
                      className={togglePill(on)}
                    >
                      {DAY_LABELS[w]}
                    </button>
                  )
                })}
              </div>
              {(value.monthPositions.size > 1 ||
                value.monthWeekdays.size > 1) && (
                <p className="text-[10px] text-text-faint">
                  Picks the chosen occurrence(s) counting across the selected
                  weekdays — e.g. all weekdays + “last” = the last weekday of
                  the month.
                </p>
              )}
            </div>
          )}
        </div>
      )}

      <div>
        <p className="mb-1 text-[10px] uppercase tracking-wider text-text-faint">
          Ends
        </p>
        <div className="space-y-1.5">
          <label className="flex items-center gap-2">
            <input
              type="radio"
              checked={value.term === 'never'}
              onChange={() => onChange({ term: 'never' })}
              className="accent-current"
            />
            <span>Never</span>
          </label>
          <label className="flex items-center gap-2">
            <input
              type="radio"
              checked={value.term === 'count'}
              onChange={() => onChange({ term: 'count' })}
              className="accent-current"
            />
            <span>After</span>
            <input
              type="number"
              min={1}
              max={999}
              value={value.count}
              onChange={(e) =>
                onChange({
                  term: 'count',
                  count: Math.max(1, Math.floor(Number(e.target.value) || 1)),
                })
              }
              aria-label="Occurrences"
              className={`${field} w-16`}
            />
            <span>occurrences</span>
          </label>
          <label className="flex items-center gap-2">
            <input
              type="radio"
              checked={value.term === 'until'}
              onChange={() => onChange({ term: 'until' })}
              className="accent-current"
            />
            <span>Until</span>
            <DateField
              value={value.until}
              onChange={(until) => onChange({ term: 'until', until })}
              ariaLabel="End date"
              className={field}
            />
          </label>
        </div>
      </div>
    </div>
  )
}

// One editable reminder line. A preset drop-down covers the common
// offsets; any other value shows as a "Custom" entry with a minutes
// stepper so imported/odd offsets can be tweaked without losing them.
// `seconds` is signed: negative = before DTSTART, 0 = at start.
function ReminderRow({
  seconds,
  initialCustom,
  onChange,
  onRemove,
}: {
  seconds: number
  initialCustom: boolean
  onChange: (seconds: number) => void
  onRemove: () => void
}) {
  const field =
    'min-h-9 rounded-md border border-border bg-bg px-2 text-sm text-text outline-none focus:border-accent'
  const [custom, setCustom] = useState(initialCustom)
  const [customUnit, setCustomUnit] = useState<'min' | 'hour' | 'day'>(() => {
    const m = Math.abs(seconds)
    if (m !== 0 && m % 86_400 === 0) return 'day'
    if (m !== 0 && m % 3_600 === 0) return 'hour'
    return 'min'
  })
  // Seconds per unit for the custom stepper.
  const unitFactor = customUnit === 'day' ? 86_400 : customUnit === 'hour' ? 3_600 : 60
  // The amount shown in the stepper (always positive; direction is separate).
  const customAmount = Math.round(Math.abs(seconds) / unitFactor)

  const setFromCustom = (amount: number) => {
    onChange((seconds < 0 ? -amount : amount) * unitFactor)
  }

  return (
    <div className="flex items-center gap-1.5">
      <select
        value={custom ? 'custom' : String(-seconds)}
        onChange={(e) => {
          if (e.target.value === 'custom') {
            setCustom(true)
            return
          }
          setCustom(false)
          onChange(-Number(e.target.value))
        }}
        aria-label="Reminder time"
        className={`${field} min-w-0 flex-1`}
      >
        {REMINDER_PRESETS.map((p) => (
          <option key={p.value} value={String(p.value)}>
            {p.label}
          </option>
        ))}
        <option value="custom">Custom…</option>
      </select>
      {custom && (
        <>
          <input
            type="number"
            min={0}
            value={customAmount}
            onChange={(e) => {
              const n = Math.max(0, Math.floor(Number(e.target.value) || 0))
              setFromCustom(n)
            }}
            aria-label="Reminder amount"
            className={`${field} w-16`}
          />
          <select
            value={customUnit}
            onChange={(e) => {
              const unit = e.target.value as 'min' | 'hour' | 'day'
              setCustomUnit(unit)
              // Re-express the same offset in the new unit, rounded to a
              // whole unit, keeping the before/after direction.
              const factor = unit === 'day' ? 86_400 : unit === 'hour' ? 3_600 : 60
              const n =
                seconds === 0 ? 0 : Math.max(1, Math.round(Math.abs(seconds) / factor))
              onChange((seconds < 0 ? -n : n) * factor)
            }}
            aria-label="Reminder unit"
            className={field}
          >
            <option value="min">min</option>
            <option value="hour">hour(s)</option>
            <option value="day">day(s)</option>
          </select>
          <select
            value={seconds < 0 ? 'before' : 'after'}
            onChange={(e) =>
              onChange(
                e.target.value === 'before'
                  ? -Math.abs(seconds)
                  : Math.abs(seconds),
              )
            }
            aria-label="Reminder direction"
            className={field}
          >
            <option value="before">before</option>
            <option value="after">after</option>
          </select>
        </>
      )}
      <button
        type="button"
        onClick={onRemove}
        aria-label="Remove reminder"
        title="Remove reminder"
        className="flex h-8 w-8 shrink-0 items-center justify-center rounded-md border border-border text-text-muted hover:border-danger hover:text-danger"
      >
        <AppIcon name="trash" className="h-4 w-4" />
      </button>
    </div>
  )
}

// Searchable calendar picker replacing the native <select>. Native selects
// only do single-character first-letter typeahead (and inconsistently in
// WebKitGTK), so this offers a seamless search box: type to filter, with
// name-prefix matches floated to the top and the closest match
// highlighted; ↑/↓ move, Enter selects, Esc closes. Falls back to showing
// the full list when the query is empty.
function CalendarSelect({
  value,
  calendars,
  onChange,
  title,
}: {
  value: string
  calendars: CollectionInfo[]
  onChange: (uid: string) => void
  title?: string
}) {
  const [open, setOpen] = useState(false)
  const [query, setQuery] = useState('')
  const [activeIdx, setActiveIdx] = useState(0)
  const rootRef = useRef<HTMLDivElement>(null)
  const inputRef = useRef<HTMLInputElement>(null)
  // Refs to each option button, so the highlighted one can be scrolled
  // into view as ↑/↓ moves the highlight (the list is max-h-48
  // overflow-y-auto; without this the highlight runs off-screen).
  const optionRefs = useRef<Array<HTMLButtonElement | null>>([])

  const current = calendars.find((c) => c.uid === value)
  const q = query.trim().toLowerCase()
  const filtered = useMemo(() => {
    if (!q) return calendars
    const starts = calendars.filter((c) => c.name.toLowerCase().startsWith(q))
    const rest = calendars.filter(
      (c) =>
        !c.name.toLowerCase().startsWith(q) &&
        c.name.toLowerCase().includes(q),
    )
    return [...starts, ...rest]
  }, [calendars, q])

  const updateQuery = (next: string) => {
    setQuery(next)
    setActiveIdx(0)
  }

  useEffect(() => {
    if (open) inputRef.current?.focus()
  }, [open])
  // Keep the highlighted option in view — on ↑/↓ moves, on re-open,
  // and on filter changes (which reset activeIdx to 0). Same pattern
  // as the other pickers (GlobalSearchModal, MetaSearchModal, …).
  useEffect(() => {
    if (!open) return
    optionRefs.current[activeIdx]?.scrollIntoView({ block: 'nearest' })
  }, [activeIdx, q, open])
  useEffect(() => {
    if (!open) return
    const onDown = (e: MouseEvent) => {
      if (!rootRef.current?.contains(e.target as Node)) {
        setOpen(false)
        updateQuery('')
      }
    }
    window.addEventListener('mousedown', onDown)
    return () => window.removeEventListener('mousedown', onDown)
  }, [open])

  const choose = (uid: string) => {
    onChange(uid)
    setOpen(false)
    updateQuery('')
  }
  const swatch = (c: CollectionInfo | undefined) => (
    <span
      aria-hidden
      className="h-2.5 w-2.5 shrink-0 rounded-full"
      style={{ background: c?.color ?? 'var(--color-accent)' }}
    />
  )

  return (
    <div ref={rootRef} className="relative min-w-0 flex-1">
      <button
        type="button"
        title={title}
        onClick={() => setOpen((o) => !o)}
        onKeyDown={(e) => {
          if (open) return
          // Tab here and just start typing: open the picker pre-seeded with
          // the first character so it filters immediately, instead of
          // needing Enter/Space to open first. Space still toggles open
          // (its native button behaviour), and chords are left alone.
          if (
            e.key.length === 1 &&
            e.key !== ' ' &&
            !e.ctrlKey &&
            !e.metaKey &&
            !e.altKey
          ) {
            e.preventDefault()
            updateQuery(e.key)
            setOpen(true)
          }
        }}
        aria-haspopup="listbox"
        aria-expanded={open}
        className="flex min-h-9 w-full items-center gap-2 rounded-md border border-border bg-bg px-2 py-1.5 text-left text-sm text-text outline-none focus:border-accent"
      >
        {swatch(current)}
        <span className="truncate">{current?.name ?? 'Select calendar'}</span>
        <span className="ml-auto shrink-0 text-text-faint">
          <AppIcon name="chevronDown" className="h-4 w-4" />
        </span>
      </button>
      {open && (
        <div className="absolute left-0 right-0 z-50 mt-1 overflow-hidden rounded-md border border-border bg-surface shadow-xl">
          <input
            ref={inputRef}
            value={query}
            onChange={(e) => updateQuery(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'ArrowDown') {
                e.preventDefault()
                setActiveIdx((i) => Math.min(filtered.length - 1, i + 1))
              } else if (e.key === 'ArrowUp') {
                e.preventDefault()
                setActiveIdx((i) => Math.max(0, i - 1))
              } else if (e.key === 'Enter') {
                e.preventDefault()
                const c = filtered[activeIdx]
                if (c) choose(c.uid)
              } else if (e.key === 'Escape') {
                e.preventDefault()
                setOpen(false)
                updateQuery('')
              }
            }}
            placeholder="Search calendars…"
            className="w-full border-b border-border bg-surface-2 px-2 py-1.5 text-sm text-text outline-none placeholder:text-text-faint"
          />
          <ul role="listbox" className="max-h-48 overflow-y-auto py-1">
            {filtered.length === 0 ? (
              <li className="px-2 py-1.5 text-xs text-text-faint">
                No matching calendar
              </li>
            ) : (
              filtered.map((c, i) => (
                <li key={c.uid}>
                  <button
                    ref={(el) => {
                      optionRefs.current[i] = el
                    }}
                    type="button"
                    role="option"
                    aria-selected={c.uid === value}
                    onMouseEnter={() => setActiveIdx(i)}
                    onClick={() => choose(c.uid)}
                    className={`flex min-h-9 w-full items-center gap-2 px-2 py-1.5 text-left text-sm ${
                      i === activeIdx
                        ? 'bg-surface-2 text-text'
                        : 'text-text-muted'
                    } ${c.uid === value ? 'font-medium' : ''}`}
                  >
                    {swatch(c)}
                    <span className="truncate">{c.name}</span>
                    {c.uid === value && (
                      <span className="ml-auto shrink-0 text-accent">
                        <AppIcon name="check" className="h-4 w-4" />
                      </span>
                    )}
                  </button>
                </li>
              ))
            )}
          </ul>
        </div>
      )}
    </div>
  )
}
