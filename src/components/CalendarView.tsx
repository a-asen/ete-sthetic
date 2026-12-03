import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import {
  EventConflictError,
  createCalendar,
  createEvent,
  createEventRaw,
  deleteEvent,
  duplicateEvent,
  deleteCollection,
  forceUpdateEvent,
  listCalendars,
  listEventItems,
  logout,
  moveEventToCollection,
  replaceEventRaw,
  toggleComplete,
  updateCollectionMeta,
  updateEvent,
} from '../services/etebase'
import { loadCalTasks, type CalTask } from '../services/caltasks'
import {
  bdayCategoriesIndex,
  isBdayVisible,
  loadCalBirthdays,
  type CalBirthday,
} from '../services/birthdays'
import {
  fetchIcsSubscription,
  listSubscriptions,
  suggestSubscriptionName,
  writeSubscriptions,
  type IcsSubscription,
} from '../services/icsSubscriptions'
import {
  clearSubSnapshot,
  loadSubSnapshot,
  saveSubSnapshot,
} from '../services/icsSubscriptionSnapshot'
import {
  WEATHER_ARCHIVE_DELAY_DAYS,
  backfillWeatherArchive,
  loadWeatherArchive,
  saveWeatherArchive,
  weatherArchiveScopeKey,
  type WeatherArchiveScope,
} from '../services/weatherArchive'
import {
  cacheSourceMatches,
  fetchCustomWeatherJson,
  fetchWeather,
  HOURLY_DETAIL_VERSION,
  isStaticWeatherUrl,
  parseYrPlaceId,
  readWeatherCache,
  writeWeatherCache,
  type DailyForecast,
  type HourlyForecast,
  type WeatherExternalPanel,
  type WeatherLocation,
} from '../services/weather'
import {
  addExdate,
  detachedEvent,
  newSeriesFrom,
  truncateUntil,
} from '../services/recurrence-edit'
import type { CollectionInfo, EventItem } from '../types'
import {
  parseVEvent,
  type NewVEventArgs,
  type VEventPatch,
} from '../services/vevent'
import {
  type CalView,
  addDays,
  bucketByDay,
  dayKey,
  monthGridDays,
  startOfDay,
  stepAnchor,
  titleSegments,
  viewDayRange,
} from '../services/caldate'
import {
  DISPLAY_TZ_CHANGED_EVENT,
  displayTz,
  instantOfRender,
  renderOf,
  systemTz,
} from '../services/times'
import {
  loadCalSnapshot,
  loadCalendarsList,
  saveCalSnapshot,
  saveCalendarsList,
} from '../services/calsnapshot'
import { getCalMemory, patchCalMemory } from '../services/calstore'
import {
  logSyncFailure,
  registerSyncAllHandler,
  setModuleSyncing,
} from '../services/syncStatus'
import { onCollectionChanged } from '../services/windowSync'
import {
  isIcsFile,
  parseIcsCandidates,
  type IcsImportCandidate,
} from '../services/icsImport'
import { ImportIcsModal, type ImportPlanEntry } from './calendar/ImportIcsModal'
import { ConfirmModal } from './ConfirmModal'
import { DateField } from './DateField'
import { PasteIcsModal } from './calendar/PasteIcsModal'
import {
  CONTACT_OPEN_EVENT,
  ICS_OPEN_EVENT,
  type ContactOpenDetail,
  type IcsOpenDetail,
} from '../App'
import { MonthGrid } from './calendar/MonthGrid'
import { TimeGrid } from './calendar/TimeGrid'
import { YearGrid } from './calendar/YearGrid'
import { CalendarSidebar } from './calendar/CalendarSidebar'
import { AppIcon } from './AppIcon'
import { CalendarSettingsPopover } from './calendar/CalendarSettingsPopover'
import { YearPickerPopover } from './calendar/YearPickerPopover'
import { MonthPickerPopover } from './calendar/MonthPickerPopover'
import { DayPickerPopover } from './calendar/DayPickerPopover'
import { useCalendarPreferences } from '../hooks/useCalendarPreferences'
import { MAX_END_H } from '../services/calendarPreferences'
import {
  INTERFACE_SCALE_CHANGED_EVENT,
  readInterfaceScale,
} from '../services/interfaceScale'
import { EventComposer } from './calendar/EventComposer'
import { ConflictModal } from './calendar/ConflictModal'
import { EventPopover } from './calendar/EventPopover'
import { DuplicatePickerPopover } from './calendar/DuplicatePickerPopover'
import { DayPopover } from './calendar/DayPopover'
import { WeatherDetailPopover } from './calendar/WeatherDetailPopover'
import {
  RecurrenceScopeModal,
  type RecurScope,
} from './calendar/RecurrenceScopeModal'
import { matchesBinding } from '../services/keybindings'
import { expandEvents } from '../services/recurrence'
import { startAlarmScheduler } from '../services/alarms'
import { buildIcs, splitIcs } from '../services/ics'
import { ContextMenu, type ContextMenuState } from './ContextMenu'
import { open as openDialog, save as saveDialog } from '@tauri-apps/plugin-dialog'
import { readTextFile, writeTextFile } from '@tauri-apps/plugin-fs'

// Persisted calendar UI prefs not yet moved to useCalendarPreferences.
const DEFAULT_CAL_KEY = 'cal.defaultCal'
const SIDEBAR_WIDTH_KEY = 'cal.sidebarWidth'
const LOCKED_CALS_KEY = 'cal.lockedCalendars'
const HIDDEN_CALS_KEY = 'cal.hiddenCalendars'
const SHOW_DELETED_CALS_KEY = 'cal.showDeleted'

const SIDEBAR_MIN_WIDTH = 160
const SIDEBAR_MAX_WIDTH = 420
const SIDEBAR_DEFAULT_WIDTH = 240

// Days in a given month (0-indexed month). Used by the year-picker jump
// to clamp the day when the target month is shorter than the current
// (e.g. Jan 31 → Feb would otherwise roll into March).
function daysInMonth(year: number, month: number): number {
  return new Date(year, month + 1, 0).getDate()
}

// Turn a sync / load failure into a human-readable toast message. Etebase
// and the underlying fetch surface network failures as terse strings
// ("Network request failed", "Failed to fetch", …); we detect those and
// explain the situation rather than dumping the bare message, while still
// appending it so a non-network error stays diagnosable.
function describeCalError(e: unknown, action: string): string {
  const msg = e instanceof Error ? e.message : String(e)
  if (
    /network|fetch|failed to fetch|load failed|econn|timeout|timed out|offline|dns|unreachable/i.test(
      msg,
    )
  ) {
    return `${action} failed — network error. Check your connection, then sync again.`
  }
  return `${action} failed: ${msg}`
}

// One line in the import details log — a human-readable record of what
// happened to each event as it was uploaded.
interface ImportLogEntry {
  summary: string
  when: string
  outcome: 'added' | 'updated' | 'failed'
  error?: string
}

interface ImportState {
  total: number
  done: number
  added: number
  updated: number
  failed: number
  log: ImportLogEntry[]
  expanded: boolean
  // running → user can cancel; finished/cancelled → user can close.
  status: 'running' | 'finished' | 'cancelled'
}

// Compact, readable "when" for an event in the import log.
function fmtImportWhen(start: Date | undefined, allDay: boolean): string {
  if (!start) return 'No date'
  if (allDay) {
    return start.toLocaleDateString(undefined, {
      weekday: 'short',
      month: 'short',
      day: 'numeric',
      year: 'numeric',
    })
  }
  return start.toLocaleString(undefined, {
    weekday: 'short',
    month: 'short',
    day: 'numeric',
    hour: 'numeric',
    minute: '2-digit',
  })
}

function readBool(key: string): boolean {
  try {
    return localStorage.getItem(key) === '1'
  } catch {
    return false
  }
}
function writeBool(key: string, v: boolean): void {
  try {
    localStorage.setItem(key, v ? '1' : '0')
  } catch {
    // Private mode / storage disabled — pref just won't persist.
  }
}
function readStr(key: string): string {
  try {
    return localStorage.getItem(key) ?? ''
  } catch {
    return ''
  }
}
function writeStr(key: string, v: string): void {
  try {
    localStorage.setItem(key, v)
  } catch {
    // Non-fatal — see writeBool.
  }
}

function readNum(key: string, fallback: number, min: number, max: number): number {
  try {
    const raw = localStorage.getItem(key)
    if (raw == null) return fallback
    const n = Number(raw)
    if (!Number.isFinite(n)) return fallback
    return Math.max(min, Math.min(max, n))
  } catch {
    return fallback
  }
}
function writeNum(key: string, v: number): void {
  try {
    localStorage.setItem(key, String(v))
  } catch {
    // not fatal
  }
}

const VIEWS: { id: CalView; label: string }[] = [
  { id: 'day', label: 'Day' },
  { id: '3day', label: '3 days' },
  { id: 'week', label: 'Week' },
  { id: 'month', label: 'Month' },
  { id: 'year', label: 'Year' },
]

const ACCENT = 'var(--color-accent)'

function mergeDaily(
  prev: DailyForecast[],
  incoming: DailyForecast[],
): DailyForecast[] {
  const m = new Map(prev.map((d) => [d.dayKey, d]))
  for (const d of incoming) m.set(d.dayKey, d)
  return [...m.values()]
}

function mergeHourly(
  prev: HourlyForecast[],
  incoming: HourlyForecast[],
): HourlyForecast[] {
  const m = new Map(prev.map((h) => [h.key, h]))
  for (const h of incoming) m.set(h.key, h)
  return [...m.values()]
}

interface CalendarViewProps {
  onLoggedOut: () => void
  // "Reveal this event" from the global meta-search: jump the view to its
  // date. Consumed once via onPendingOpenConsumed.
  pendingOpen?: { calUid: string; itemUid: string; startMs: number | null } | null
  onPendingOpenConsumed?: () => void
}

export function CalendarView({
  onLoggedOut,
  pendingOpen,
  onPendingOpenConsumed,
}: CalendarViewProps) {
  // Seed all state from the process-lifetime memory cache, so switching
  // back into the calendar is instant (no spinner, no refetch).
  const m0 = getCalMemory()
  const [calendars, setCalendars] = useState<CollectionInfo[] | null>(
    () => m0.calendars,
  )
  // Transient bottom toast for ICS import/export + sync feedback. Sync /
  // load failures (incl. network errors) surface here rather than as a
  // full-screen takeover — a flaky connection shouldn't blank the calendar
  // when we already have cached events to show.
  const [notice, setNotice] = useState<string | null>(null)
  // Sync / load failures (incl. network errors). Unlike `notice` this is a
  // persistent, dismissible red banner — a connection problem is worth
  // keeping on screen until the user acts, not flashing for 4s. Cleared
  // when a sync attempt starts or succeeds.
  const [syncError, setSyncError] = useState<string | null>(null)
  // Live state for an in-flight (or just-finished) ICS import. Drives the
  // bottom progress panel: a progress bar, a Cancel button, and an
  // expandable per-event log. Stays up after completion (with a Close
  // button) so the user can review the summary; null when idle.
  const [importState, setImportState] = useState<ImportState | null>(null)
  // Flipped true by the Cancel button; the import loops check it between
  // events and stop early. A ref (not state) so the running loop sees the
  // latest value without being re-created.
  const importCancelRef = useRef(false)
  const ioBusy = useRef(false)
  const [eventsByCal, setEventsByCal] = useState<Map<string, EventItem[]>>(
    () => new Map(m0.eventsByCal),
  )
  // Which calendars are toggled off in the sidebar. Persisted to
  // localStorage so the user's show/hide choices survive app restarts
  // (the warm in-memory cache covers module switches; this covers
  // open/close cycles). Seeded from the warm cache first, else disk.
  const [hidden, setHidden] = useState<Set<string>>(() => {
    if (m0.hidden.size > 0) return new Set(m0.hidden)
    try {
      const raw = localStorage.getItem(HIDDEN_CALS_KEY)
      if (!raw) return new Set()
      const arr = JSON.parse(raw) as unknown
      return Array.isArray(arr)
        ? new Set(arr.filter((x): x is string => typeof x === 'string'))
        : new Set()
    } catch {
      return new Set()
    }
  })
  // Persist show/hide choices to disk on every change (toggleCal,
  // show-all, hide-all all flow through `hidden`). Covers app restarts;
  // the calMemory mirror below covers in-session module switches.
  useEffect(() => {
    try {
      localStorage.setItem(HIDDEN_CALS_KEY, JSON.stringify([...hidden]))
    } catch {
      // Quota / disabled storage — choices just won't persist this session.
    }
  }, [hidden])
  // Locked calendars — events in them are read-only (no create / edit /
  // move / delete / import). Persisted to localStorage so a lock survives
  // restart; seeded from the warm in-memory mirror first.
  const [lockedCals, setLockedCals] = useState<Set<string>>(() => {
    if (m0.lockedCals.size > 0) return new Set(m0.lockedCals)
    try {
      const raw = localStorage.getItem(LOCKED_CALS_KEY)
      if (!raw) return new Set()
      const arr = JSON.parse(raw) as unknown
      return Array.isArray(arr)
        ? new Set(arr.filter((x): x is string => typeof x === 'string'))
        : new Set()
    } catch {
      return new Set()
    }
  })
  const toggleLock = useCallback((uid: string) => {
    setLockedCals((prev) => {
      const next = new Set(prev)
      if (next.has(uid)) next.delete(uid)
      else next.add(uid)
      try {
        localStorage.setItem(LOCKED_CALS_KEY, JSON.stringify([...next]))
      } catch {
        // Persistence is non-fatal — the lock still holds in-session.
      }
      patchCalMemory({ lockedCals: next })
      return next
    })
  }, [])
  const isCalLocked = useCallback(
    (uid: string) => lockedCals.has(uid),
    [lockedCals],
  )
  // Show server-side tombstones (calendars deleted in this or another
  // client) in the sidebar, badged and read-only. Mirrors the tasks
  // module's "show deleted lists". Persisted so it survives restart.
  const [showDeletedCals, setShowDeletedCals] = useState<boolean>(() =>
    readBool(SHOW_DELETED_CALS_KEY),
  )
  // Pending calendar-delete confirmation (uid + name for the modal copy).
  const [deletingCal, setDeletingCal] = useState<{
    uid: string
    name: string
  } | null>(null)
  const [loadingCount, setLoadingCount] = useState(0)
  const [view, setView] = useState<CalView>(() => m0.view)
  const [anchor, setAnchor] = useState<Date>(() => new Date(m0.anchorMs))
  const [tasks, setTasks] = useState<CalTask[]>(() => m0.tasks)

  // Calendar preferences shared with the settings popover and (eventually)
  // a global settings panel. The hook persists to localStorage, mirrors
  // warm-cache state into calMemory, and broadcasts changes so multiple
  // instances stay in sync.
  const {
    showWeekNum,
    toggleShowWeekNum,
    showTasks,
    toggleShowTasks,
    showBirthdays,
    toggleShowBirthdays,
    hiddenBdayCategories,
    toggleBdayCategory,
    weatherLocation,
    setWeatherLocation: setWeatherLocationPref,
    weatherUnits,
    setWeatherUnits,
    weatherRefreshMin,
    setWeatherRefreshMin,
    weatherPastDays,
    setWeatherPastDays,
    weatherProvider,
    setWeatherProvider,
    weatherCustomUrl,
    setWeatherCustomUrl,
    weatherExternalPanel,
    setWeatherExternalPanel,
    weatherYrPlace,
    setWeatherYrPlace,
    weatherCustomEmbedUrl,
    setWeatherCustomEmbedUrl,
    weatherBackground,
    setWeatherBackground,
    weatherToolbarIcon,
    setWeatherToolbarIcon,
    weatherArchive,
    setWeatherArchive,
    calMainZoom,
    adjustCalMainZoom,
    calSidebarZoom,
    adjustCalSidebarZoom,
    calHourPx,
    adjustCalHourPx,
    calSort,
    setCalSort,
    calSortReverse,
    toggleCalSortReverse,
    dayWindowOn,
    toggleDayWindow,
    dayWindow,
    setDayWindow,
    weekendWindowOn,
    toggleWeekendWindow,
    weekendWindow,
    setWeekendWindow,
  } = useCalendarPreferences()

  // Global interface scale composed on top of the calendar's own pane
  // zooms so the chrome tracks the rest of the app.
  const [interfaceScale, setInterfaceScale] = useState<number>(
    readInterfaceScale,
  )
  useEffect(() => {
    const refresh = () => setInterfaceScale(readInterfaceScale())
    window.addEventListener(INTERFACE_SCALE_CHANGED_EVENT, refresh)
    return () =>
      window.removeEventListener(INTERFACE_SCALE_CHANGED_EVENT, refresh)
  }, [])

  // Birthdays overlay (fed from the contacts module's cache or, on a
  // cold first use, directly from etebase). Off by default — opt-in to
  // keep the calendar visually unchanged for users who don't want it.
  const [birthdays, setBirthdays] = useState<CalBirthday[]>(
    () => m0.birthdays,
  )

  // ICS subscriptions — remote read-only feeds. List is persisted via
  // icsSubscriptions.ts; fetched events live in `eventsBySub` which
  // mirrors `eventsByCal`'s shape so the rest of the render path can
  // merge them with a single union.
  const [subscriptions, setSubscriptions] = useState<IcsSubscription[]>(
    () =>
      m0.subscriptions.length > 0 ? m0.subscriptions : listSubscriptions(),
  )
  const [eventsBySub, setEventsBySub] = useState<Map<string, EventItem[]>>(
    () => new Map(m0.eventsBySub),
  )
  const [hiddenSubs, setHiddenSubs] = useState<Set<string>>(
    () => new Set(m0.hiddenSubs),
  )
  const [syncingSubIds, setSyncingSubIds] = useState<Set<string>>(
    () => new Set(),
  )

  // Cold-cache hydration: when the warm CalMemory map is empty
  // (fresh module mount / app start), pull each subscription's
  // last-known events off disk so the grid paints immediately
  // instead of waiting for the first HTTP fetch. The periodic
  // refresh / on-mount network sync still runs alongside — the
  // snapshot is just the "show something useful right now" path.
  useEffect(() => {
    if (m0.eventsBySub.size > 0) return
    if (subscriptions.length === 0) return
    let cancelled = false
    void (async () => {
      const loaded: [string, EventItem[]][] = []
      for (const sub of subscriptions) {
        const snap = await loadSubSnapshot(sub.id)
        if (snap && snap.events.length > 0) {
          loaded.push([sub.id, snap.events])
        }
      }
      if (cancelled || loaded.length === 0) return
      setEventsBySub((prev) => {
        const next = new Map(prev)
        // Only fill in entries that aren't already populated — a
        // network fetch that landed before the snapshot read takes
        // precedence (fresher data).
        for (const [id, events] of loaded) {
          if (!next.has(id) || next.get(id)?.length === 0) {
            next.set(id, events)
          }
        }
        return next
      })
    })()
    return () => {
      cancelled = true
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  // Apply a partial update to one subscription and persist immediately
  // so a crash before the next render doesn't lose the change.
  const updateSubscription = useCallback(
    (id: string, patch: Partial<IcsSubscription>) => {
      setSubscriptions((prev) => {
        const next = prev.map((s) => (s.id === id ? { ...s, ...patch } : s))
        writeSubscriptions(next)
        return next
      })
    },
    [],
  )

  const fetchSubscription = useCallback(
    async (id: string) => {
      const sub = subscriptions.find((s) => s.id === id)
      if (!sub) return
      setSyncingSubIds((p) => {
        const n = new Set(p)
        n.add(id)
        return n
      })
      try {
        const result = await fetchIcsSubscription(sub.url, undefined, {
          etag: sub.etag ?? null,
          lastModified: sub.lastModified ?? null,
        })
        const now = Date.now()
        if (result.kind === 'not-modified') {
          // Server confirmed the cached copy is still current — keep
          // the existing events untouched and just bump the sync
          // timestamp + persist any refreshed validators.
          updateSubscription(id, {
            lastSyncedAt: now,
            lastError: null,
            etag: result.etag,
            lastModified: result.lastModified,
          })
        } else {
          setEventsBySub((prev) => {
            const next = new Map(prev)
            next.set(id, result.events)
            return next
          })
          updateSubscription(id, {
            lastSyncedAt: now,
            lastError: null,
            etag: result.etag,
            lastModified: result.lastModified,
          })
          // Persist for the next cold start. Fire-and-forget — a write
          // failure is non-fatal (in-memory cache still works), and we
          // don't want the spinner to wait on disk I/O.
          void saveSubSnapshot({
            version: 1,
            id,
            events: result.events,
            lastSyncedAt: now,
          })
        }
      } catch (e) {
        updateSubscription(id, {
          lastError: e instanceof Error ? e.message : String(e),
        })
      } finally {
        setSyncingSubIds((p) => {
          const n = new Set(p)
          n.delete(id)
          return n
        })
      }
    },
    [subscriptions, updateSubscription],
  )

  const handleAddSubscription = useCallback(
    (url: string) => {
      const trimmed = url.trim()
      if (!trimmed) return
      const id =
        typeof crypto !== 'undefined' && 'randomUUID' in crypto
          ? crypto.randomUUID()
          : `sub-${Date.now()}`
      const sub: IcsSubscription = {
        id,
        url: trimmed,
        name: suggestSubscriptionName(trimmed),
        color: '',
        refreshMinutes: 60,
        lastSyncedAt: null,
        lastError: null,
        etag: null,
        lastModified: null,
      }
      setSubscriptions((prev) => {
        const next = [...prev, sub]
        writeSubscriptions(next)
        return next
      })
      // Fire-and-forget — the row is added immediately so the user
      // sees feedback; fetchSubscription will mark the row syncing
      // and either populate events or surface the error badge.
      void (async () => {
        // Wait one tick so setSubscriptions lands before fetch reads
        // the list (fetchSubscription closes over `subscriptions`).
        await Promise.resolve()
        // Inline the fetch here — we can't call fetchSubscription
        // yet because its closure still has the pre-add list.
        setSyncingSubIds((p) => {
          const n = new Set(p)
          n.add(id)
          return n
        })
        try {
          const result = await fetchIcsSubscription(sub.url)
          const now = Date.now()
          // First-ever fetch — we have no prior validators, so the
          // server can only return 'fresh'. The narrowed branch isn't
          // exhaustive at the type level (the return is the union),
          // so guard explicitly.
          if (result.kind === 'fresh') {
            setEventsBySub((prev) => {
              const next = new Map(prev)
              next.set(id, result.events)
              return next
            })
            updateSubscription(id, {
              lastSyncedAt: now,
              lastError: null,
              etag: result.etag,
              lastModified: result.lastModified,
            })
            void saveSubSnapshot({
              version: 1,
              id,
              events: result.events,
              lastSyncedAt: now,
            })
          } else {
            updateSubscription(id, {
              lastSyncedAt: now,
              lastError: null,
              etag: result.etag,
              lastModified: result.lastModified,
            })
          }
        } catch (e) {
          updateSubscription(id, {
            lastError: e instanceof Error ? e.message : String(e),
          })
        } finally {
          setSyncingSubIds((p) => {
            const n = new Set(p)
            n.delete(id)
            return n
          })
        }
      })()
    },
    [updateSubscription],
  )

  const handleRemoveSubscription = useCallback((id: string) => {
    setSubscriptions((prev) => {
      const next = prev.filter((s) => s.id !== id)
      writeSubscriptions(next)
      return next
    })
    setEventsBySub((prev) => {
      const next = new Map(prev)
      next.delete(id)
      return next
    })
    // Wipe the on-disk cache so a re-add of the same URL (with a new
    // id) doesn't briefly paint old events. Fire-and-forget.
    void clearSubSnapshot(id)
    setHiddenSubs((prev) => {
      if (!prev.has(id)) return prev
      const next = new Set(prev)
      next.delete(id)
      return next
    })
  }, [])

  const handleRenameSubscription = useCallback(
    (id: string, name: string) => {
      updateSubscription(id, { name: name.trim() })
    },
    [updateSubscription],
  )

  const toggleSub = useCallback((id: string) => {
    setHiddenSubs((prev) => {
      const next = new Set(prev)
      if (next.has(id)) next.delete(id)
      else next.add(id)
      return next
    })
  }, [])

  // Weather overlay. Seeded from localStorage; the fetched forecast
  // and its source location/units live alongside in `weatherCache`
  // so a module switch (or app restart) shows the last forecast
  // immediately without waiting for a re-fetch.
  // Only seed the grid from a cache produced by the *current* provider and
  // custom endpoint. A cache left over from another provider must never be
  // rendered while the new source is loading (or after it fails).
  const initialCache = useMemo(() => {
    const cache = readWeatherCache()
    if (!cache) return null
    const sourceUrl =
      weatherProvider === 'custom-json' ? weatherCustomUrl : ''
    return cacheSourceMatches(cache, weatherProvider, sourceUrl)
      ? cache
      : null
  }, [weatherProvider, weatherCustomUrl])
  // Tracks the provider/source the in-memory forecast came from, so a
  // fetch triggered by a provider change can drop the old data before it
  // hits the network.
  const weatherSourceRef = useRef<string | null>(
    initialCache
      ? `${weatherProvider}\n${weatherProvider === 'custom-json' ? weatherCustomUrl : ''}`
      : null,
  )
  const [weatherDaily, setWeatherDaily] = useState<DailyForecast[]>(
    () => initialCache?.daily ?? [],
  )
  const [weatherHourly, setWeatherHourly] = useState<HourlyForecast[]>(
    () => initialCache?.hourly ?? [],
  )
  const [weatherFetchedAt, setWeatherFetchedAt] = useState<number | null>(
    () => initialCache?.fetchedAt ?? null,
  )
  const [weatherSyncing, setWeatherSyncing] = useState(false)
  const [weatherError, setWeatherError] = useState<string | null>(null)
  // Locally persisted history, merged under the live forecast below.
  // Only populated when the user has activated the archive pref.
  const [archivedDaily, setArchivedDaily] = useState<DailyForecast[]>([])
  const [archivedHourly, setArchivedHourly] = useState<HourlyForecast[]>([])

  const refreshWeather = useCallback(async () => {
    if (!weatherLocation) return
    // Cache the provider + *template* rather than the expanded request URL:
    // templates may contain {day}/{theme}, so the expanded URL changes
    // between fetches and would make every cached forecast look stale.
    const sourceUrl =
      weatherProvider === 'custom-json' ? weatherCustomUrl : ''
    const sourceKey = `${weatherProvider}\n${sourceUrl}`
    // Switching provider or custom endpoint invalidates what is on screen.
    // Drop it before the request so a failed fetch can't leave the grid
    // showing another provider's forecast.
    if (weatherSourceRef.current !== sourceKey) {
      weatherSourceRef.current = sourceKey
      setWeatherDaily([])
      setWeatherHourly([])
      setWeatherFetchedAt(null)
      writeWeatherCache(null)
    }
    setWeatherSyncing(true)
    setWeatherError(null)
    try {
      let result: { daily: DailyForecast[]; hourly: HourlyForecast[] }
      if (weatherProvider === 'custom-json') {
        const fetched = await fetchCustomWeatherJson(
          weatherCustomUrl,
          weatherLocation,
          weatherUnits,
          undefined,
          undefined,
        )
        result = fetched.result
      } else {
        result = await fetchWeather(
          weatherLocation,
          weatherUnits,
          undefined,
          weatherPastDays,
        )
      }
      // The provider/source may have changed again while this request was in
      // flight; drop a result that belongs to the previous source.
      if (weatherSourceRef.current !== sourceKey) return
      const now = Date.now()
      setWeatherDaily(result.daily)
      setWeatherHourly(result.hourly)
      setWeatherFetchedAt(now)
      writeWeatherCache({
        fetchedAt: now,
        location: weatherLocation,
        units: weatherUnits,
        pastDays: weatherPastDays,
        provider: weatherProvider,
        sourceUrl,
        daily: result.daily,
        hourly: result.hourly,
        hourlyDetailsVersion: HOURLY_DETAIL_VERSION,
      })
    } catch (e) {
      setWeatherError(e instanceof Error ? e.message : String(e))
    } finally {
      setWeatherSyncing(false)
    }
  }, [
    weatherLocation,
    weatherUnits,
    weatherPastDays,
    weatherProvider,
    weatherCustomUrl,
  ])

  // Re-fetch when location or units change, plus a periodic refresh
  // on the cadence the user picked. `refreshMinutes === 0` disables
  // the periodic tick (manual via the settings popover only).
  useEffect(() => {
    if (!weatherLocation) return
    // Only auto-fetch on (re)mount if the cached forecast is for a
    // different location/units/provider or older than the refresh window.
    // The useMemo-seeded cache survives a module switch unchanged.
    const cache = readWeatherCache()
    const sourceUrl =
      weatherProvider === 'custom-json' ? weatherCustomUrl : ''
    const stale =
      !cache ||
      !cacheSourceMatches(cache, weatherProvider, sourceUrl) ||
      cache.location.latitude !== weatherLocation.latitude ||
      cache.location.longitude !== weatherLocation.longitude ||
      cache.units !== weatherUnits ||
      (cache.pastDays ?? 0) !== weatherPastDays ||
      (cache.hourlyDetailsVersion ?? 1) !== HOURLY_DETAIL_VERSION ||
      (weatherRefreshMin > 0 &&
        Date.now() - cache.fetchedAt >= weatherRefreshMin * 60_000)
    if (stale) void refreshWeather()
  }, [
    weatherLocation,
    weatherUnits,
    weatherPastDays,
    weatherRefreshMin,
    refreshWeather,
    weatherProvider,
    weatherCustomUrl,
  ])

  useEffect(() => {
    if (!weatherLocation || weatherRefreshMin <= 0) return
    const handle = window.setInterval(
      () => void refreshWeather(),
      weatherRefreshMin * 60_000,
    )
    return () => window.clearInterval(handle)
  }, [weatherLocation, weatherRefreshMin, refreshWeather])

  // Archive scope: provider + source + location + units. Null while the
  // user hasn't activated weather history, which gates both reads and
  // writes so nothing accumulates by default.
  const weatherArchiveScope = useMemo<WeatherArchiveScope | null>(() => {
    if (!weatherLocation || !weatherArchive) return null
    return {
      location: weatherLocation,
      units: weatherUnits,
      provider: weatherProvider,
      sourceUrl: weatherProvider === 'custom-json' ? weatherCustomUrl : '',
    }
  }, [
    weatherLocation,
    weatherUnits,
    weatherProvider,
    weatherCustomUrl,
    weatherArchive,
  ])

  // Persist the live forecast into the archive whenever it changes and
  // history is active. Only days up to today are kept: future days are
  // forecasts, not history, and will be archived once they pass.
  useEffect(() => {
    if (!weatherArchiveScope) return
    const todayKey = dayKey(startOfDay(new Date()))
    const daily = weatherDaily.filter((d) => d.dayKey <= todayKey)
    const hourly = weatherHourly.filter((h) => h.dayKey <= todayKey)
    if (daily.length === 0 && hourly.length === 0) return
    void saveWeatherArchive(weatherArchiveScope, daily, hourly).catch(() => {})
  }, [weatherArchiveScope, weatherDaily, weatherHourly])

  // Live forecast first; archived rows fill any day/hour it doesn't
  // cover. Both feeds are keyed by the same dayKey / `day@HH` strings.
  const allDaily = useMemo(() => {
    const m = new Map<string, DailyForecast>()
    for (const d of weatherDaily) m.set(d.dayKey, d)
    if (weatherArchive) {
      for (const d of archivedDaily) {
        if (!m.has(d.dayKey)) m.set(d.dayKey, d)
      }
    }
    return [...m.values()]
  }, [weatherDaily, archivedDaily, weatherArchive])

  const allHourly = useMemo(() => {
    const m = new Map<string, HourlyForecast>()
    for (const h of weatherHourly) m.set(h.key, h)
    if (weatherArchive) {
      for (const h of archivedHourly) {
        if (!m.has(h.key)) m.set(h.key, h)
      }
    }
    return [...m.values()]
  }, [weatherHourly, archivedHourly, weatherArchive])

  // Index forecast by dayKey for O(1) lookup in the grid.
  const weatherByDay = useMemo(() => {
    const m = new Map<string, DailyForecast>()
    if (weatherLocation) {
      for (const d of allDaily) m.set(d.dayKey, d)
    }
    return m
  }, [allDaily, weatherLocation])
  // Index hourly entries by `YYYY-MM-DD@HH`. Used by TimeGrid's
  // weather strip to look up per-hour rows. ~168 entries (7 days × 24)
  // — small enough to scan, but a Map lets the per-day-per-hour
  // render loop stay O(1) per cell.
  const weatherByHour = useMemo(() => {
    const m = new Map<string, HourlyForecast>()
    if (weatherLocation) {
      for (const h of allHourly) m.set(h.key, h)
    }
    return m
  }, [allHourly, weatherLocation])
  // Calendar UI sizing prefs.
  const [calSidebarWidth, setCalSidebarWidth] = useState<number>(() =>
    readNum(
      SIDEBAR_WIDTH_KEY,
      SIDEBAR_DEFAULT_WIDTH,
      SIDEBAR_MIN_WIDTH,
      SIDEBAR_MAX_WIDTH,
    ),
  )
  const [isResizingCalSidebar, setIsResizingCalSidebar] = useState(false)
  const [settingsOpen, setSettingsOpen] = useState(false)
  // The calendar title is split into day / month / year segments, each
  // opening its own quick picker. Mirrors the settings popover toggle
  // pattern; only one picker is open at a time.
  const [titlePopover, setTitlePopover] = useState<
    'day' | 'month' | 'year' | null
  >(null)

  async function handleLogout() {
    await logout()
    onLoggedOut()
  }


  // Clearing the weather location must also drop the cached forecast so the
  // grid doesn't keep showing stale labels for the old location. This is a
  // runtime/cache concern, not a preference, so it stays in the view.
  const setWeatherLocation = useCallback((loc: WeatherLocation | null) => {
    setWeatherLocationPref(loc)
    if (loc === null) {
      setWeatherDaily([])
      setWeatherHourly([])
      setWeatherFetchedAt(null)
      writeWeatherCache(null)
    }
  }, [setWeatherLocationPref])

  // Weather detail popover: anchored dialog showing hourly breakdown + any
  // configured external panel. Null when closed.
  const [weatherDetail, setWeatherDetail] = useState<{
    day: Date
    anchor: { x: number; y: number }
    tab?: WeatherExternalPanel
  } | null>(null)
  const [weatherMenu, setWeatherMenu] = useState<ContextMenuState | null>(null)

  const openWeatherDetail = useCallback(
    (day: Date, anchor: { x: number; y: number }, tab?: WeatherExternalPanel) => {
      setWeatherDetail({ day, anchor, tab })
    },
    [],
  )

  // Stable handler for the grids' weather cells. MonthGrid passes a day key
  // (YYYY-MM-DD) plus the click coordinates; TimeGrid passes a Date (the hour
  // is informational only — the popover always shows the whole day).
  const onOpenWeather = useCallback(
    (key: string, coords: { x: number; y: number }) => {
      const [year, month, day] = key.split('-').map(Number)
      if (!year || !month || !day) return
      openWeatherDetail(new Date(year, month - 1, day), coords)
    },
    [openWeatherDetail],
  )

  const onOpenWeatherAtTime = useCallback(
    (day: Date, _hour: number | null, coords: { x: number; y: number }) => {
      openWeatherDetail(day, coords)
    },
    [openWeatherDetail],
  )

  // Right-click on an hourly weather block. Offer the native hourly grid
  // and whichever external panel is configured, without making the plain
  // click open a popover (that now toggles the inline expanded strip).
  const onWeatherContextMenu = useCallback(
    (day: Date, _hour: number, coords: { x: number; y: number }) => {
      const items: ContextMenuState['items'] = []
      if (weatherLocation) {
        items.push({
          label: 'Hourly grid',
          onSelect: () => openWeatherDetail(day, coords, 'none'),
        })
      }
      const externalReady =
        weatherExternalPanel === 'yr'
          ? parseYrPlaceId(weatherYrPlace) !== null
          : weatherExternalPanel === 'custom'
            ? !!weatherLocation || isStaticWeatherUrl(weatherCustomEmbedUrl)
            : false
      if (externalReady) {
        items.push({
          label:
            weatherExternalPanel === 'yr'
              ? 'Yr.no forecast'
              : 'Custom weather panel',
          onSelect: () => openWeatherDetail(day, coords, weatherExternalPanel),
        })
      }
      if (items.length === 0) return
      setWeatherMenu({ x: coords.x, y: coords.y, items })
    },
    [
      weatherLocation,
      weatherExternalPanel,
      weatherYrPlace,
      weatherCustomEmbedUrl,
      openWeatherDetail,
    ],
  )

  // Whether the toolbar weather button should appear. Off by default —
  // the forecast already lives in the calendar grid — and only shown when
  // the user opts in and a native source or valid external panel exists.
  const weatherButtonVisible = useMemo(() => {
    if (!weatherToolbarIcon) return false
    if (weatherLocation) return true
    if (weatherExternalPanel === 'yr')
      return parseYrPlaceId(weatherYrPlace) !== null
    if (weatherExternalPanel === 'custom')
      return isStaticWeatherUrl(weatherCustomEmbedUrl)
    return false
  }, [
    weatherToolbarIcon,
    weatherLocation,
    weatherExternalPanel,
    weatherYrPlace,
    weatherCustomEmbedUrl,
  ])

  // Per-calendar in-flight sync set (drives the row spinners). The
  // existing loadingCount is a coarse total — we want per-row feedback.
  const [syncingUids, setSyncingUids] = useState<Set<string>>(
    () => new Set(),
  )
  const syncingUidsRef = useRef<Set<string>>(new Set())

  // Most-recent successful calendar sync, for the sidebar's "Synced …"
  // label. Seeded from the warm cache (which the disk snapshot populates)
  // so a cold start shows the persisted time, not "never".
  const [lastCalSync, setLastCalSync] = useState<number | null>(() => {
    const vals = [...getCalMemory().lastSyncedAt.values()]
    return vals.length ? Math.max(...vals) : null
  })

  // User-chosen calendar new events default into. '' = not set → fall back
  // to the first visible calendar (resolved below).
  const [defaultCalPref, setDefaultCalPref] = useState<string>(() =>
    readStr(DEFAULT_CAL_KEY),
  )
  const chooseDefaultCal = useCallback((uid: string) => {
    setDefaultCalPref(uid)
    writeStr(DEFAULT_CAL_KEY, uid)
  }, [])
  // Display order for the sidebar list — driven by the calendar sort
  // pref. `calendars` itself stays as fetched (other code references the
  // server order indirectly via uid lookups).
  const sortedCalendars = useMemo(() => {
    if (!calendars) return calendars
    let arr = calendars
    if (calSort === 'name') {
      arr = [...arr].sort((a, b) =>
        (a.name || '').localeCompare(b.name || '', undefined, {
          sensitivity: 'base',
        }),
      )
    }
    if (calSortReverse) arr = [...arr].reverse()
    return arr
  }, [calendars, calSort, calSortReverse])

  const handleCalSidebarResizeStart = useCallback(
    (e: React.MouseEvent) => {
      e.preventDefault()
      const startX = e.clientX
      const startWidth = calSidebarWidth
      let latest = startWidth
      setIsResizingCalSidebar(true)
      const onMove = (ev: MouseEvent) => {
        const next = Math.max(
          SIDEBAR_MIN_WIDTH,
          Math.min(SIDEBAR_MAX_WIDTH, startWidth + (ev.clientX - startX)),
        )
        latest = next
        setCalSidebarWidth(next)
      }
      const onUp = () => {
        setIsResizingCalSidebar(false)
        window.removeEventListener('mousemove', onMove)
        window.removeEventListener('mouseup', onUp)
        writeNum(SIDEBAR_WIDTH_KEY, latest)
      }
      window.addEventListener('mousemove', onMove)
      window.addEventListener('mouseup', onUp)
    },
    [calSidebarWidth],
  )
  // Keyboard-focused day (arrow keys move it; the view pages to follow).
  const [selected, setSelected] = useState<Date>(() =>
    startOfDay(new Date(m0.anchorMs)),
  )
  // Reveal an event from the global meta-search: jump the view to its date
  // and make sure its calendar isn't hidden (else it wouldn't show).
  useEffect(() => {
    if (!pendingOpen) return
    if (pendingOpen.startMs != null) {
      const d = startOfDay(new Date(pendingOpen.startMs))
      // eslint-disable-next-line react-hooks/set-state-in-effect
      setAnchor(d)
      setSelected(d)
    }
    setHidden((prev) => {
      if (!prev.has(pendingOpen.calUid)) return prev
      const next = new Set(prev)
      next.delete(pendingOpen.calUid)
      return next
    })
    onPendingOpenConsumed?.()
  }, [pendingOpen, onPendingOpenConsumed])
  // Composer is either creating (date/hour prefill) or editing an event.
  const [composer, setComposer] = useState<
    | {
        mode: 'new'
        date: Date
        hour?: number
        start?: Date
        end?: Date
        allDay?: boolean
      }
    | { mode: 'edit'; item: EventItem; calUid: string }
    | null
  >(null)
  const [creating, setCreating] = useState(false)
  // Background save queue. Creating / editing / deleting an event no
  // longer pins the modal open until the network round-trip finishes: the
  // composer closes at once, the save runs here, and each job surfaces as
  // a floating chip at the bottom ("Saving …") that disappears on success
  // or turns red with Retry / Dismiss on failure. The composer's unsaved-
  // changes guard still calls submit() synchronously, so a module switch
  // during an in-flight save is safe.
  type SaveJob = {
    id: number
    label: string
    status: 'saving' | 'error'
    error?: string
  }
  const [saveJobs, setSaveJobs] = useState<SaveJob[]>([])
  // When more than one save is in flight the chips collapse into a single
  // summary; this toggles the full list. Failures always show the list so
  // Retry / Dismiss stay reachable.
  const [saveQueueExpanded, setSaveQueueExpanded] = useState(false)
  const saveJobSeq = useRef(0)
  const saveJobRuns = useRef(new Map<number, () => Promise<void>>())

  const dismissSaveJob = useCallback((id: number) => {
    saveJobRuns.current.delete(id)
    setSaveJobs((prev) => prev.filter((job) => job.id !== id))
  }, [])

  const failSaveJob = useCallback((id: number, e: unknown) => {
    setSaveJobs((prev) =>
      prev.map((job) =>
        job.id === id
          ? {
              ...job,
              status: 'error',
              error: e instanceof Error ? e.message : String(e),
            }
          : job,
      ),
    )
  }, [])

  const enqueueSave = useCallback(
    (label: string, run: () => Promise<void>) => {
      // A fresh batch starts collapsed; keeps an old expanded state from
      // leaking into the next queue.
      if (saveJobRuns.current.size === 0) setSaveQueueExpanded(false)
      const id = ++saveJobSeq.current
      saveJobRuns.current.set(id, run)
      setSaveJobs((prev) => [...prev, { id, label, status: 'saving' }])
      run().then(() => dismissSaveJob(id), (e) => failSaveJob(id, e))
    },
    [dismissSaveJob, failSaveJob],
  )

  const retrySaveJob = useCallback(
    (id: number) => {
      const run = saveJobRuns.current.get(id)
      if (!run) return
      setSaveJobs((prev) =>
        prev.map((job) =>
          job.id === id ? { ...job, status: 'saving', error: undefined } : job,
        ),
      )
      run().then(() => dismissSaveJob(id), (e) => failSaveJob(id, e))
    },
    [dismissSaveJob, failSaveJob],
  )

  // Keep the process-lifetime calendar cache in step even when the module
  // was switched away before the save finished — the render-state mirror
  // effect can't run after unmount. `next === null` removes the item.
  const mirrorSavedEvent = useCallback(
    (calUid: string, itemUid: string, next: EventItem | null) => {
      const mem = getCalMemory()
      const list = mem.eventsByCal.get(calUid) ?? []
      const updated = next
        ? list.some((e) => e.itemUid === itemUid)
          ? list.map((e) => (e.itemUid === itemUid ? next : e))
          : [...list, next]
        : list.filter((e) => e.itemUid !== itemUid)
      patchCalMemory({
        eventsByCal: new Map(mem.eventsByCal).set(calUid, updated),
      })
    },
    [],
  )

  // Quick-add VEVENT flows: drag-drop / paste / (future) OS open-with.
  // `importing` holds the parsed candidates while the picker is open;
  // `pastingIcs` toggles the paste textarea modal. Drag-drop fills
  // `importing` directly; paste flows into it via the picker.
  const [importing, setImporting] = useState<IcsImportCandidate[] | null>(null)
  const [pastingIcs, setPastingIcs] = useState(false)
  const [icsDragHover, setIcsDragHover] = useState(false)
  const [createErr, setCreateErr] = useState<string | null>(null)
  const [conflict, setConflict] = useState<{
    calUid: string
    itemUid: string
    localRaw: string
    serverRaw: string
  } | null>(null)
  const [conflictBusy, setConflictBusy] = useState(false)
  const [popover, setPopover] = useState<{
    item: EventItem
    calUid: string
    // True when calUid identifies an ICS subscription rather than an
    // etebase calendar, OR the user has locked the calendar — either way
    // EventPopover hides Edit / Delete so we don't write through to a
    // read-only feed or a locked calendar.
    readOnly: boolean
    // Explanatory note shown in place of the actions when read-only.
    readOnlyReason?: string
    x: number
    y: number
  } | null>(null)
  const [dayPopover, setDayPopover] = useState<{
    day: Date
    x: number
    y: number
  } | null>(null)
  // Right-click menu on a calendar event (Edit / Duplicate to… /
  // Delete), replacing the old "right-click opens the popover".
  const [evtMenu, setEvtMenu] = useState<
    | (ContextMenuState & { item: EventItem; calUid: string })
    | null
  >(null)
  // Destination picker for "Duplicate to…" — the source event plus the
  // menu position to anchor a small calendar list to.
  const [dupPick, setDupPick] = useState<{
    item: EventItem
    calUid: string
    x: number
    y: number
  } | null>(null)
  const [dupBusy, setDupBusy] = useState(false)
  // stoken per calendar — a ref (not render state); seeded from memory.
  const stokenRef = useRef<Map<string, string>>(new Map(m0.stokenByCal))
  const loadAbort = useRef<AbortController | null>(null)
  // The event currently open in the editor + the raw it was opened with,
  // so a background sync can warn if it changed underneath the user.
  const editBaseRef = useRef<{ itemUid: string; raw: string } | null>(null)
  const [serverChanged, setServerChanged] = useState(false)
  // Pending edit/delete of a recurring event, awaiting a scope choice.
  const [recurOp, setRecurOp] = useState<
    | {
        action: 'edit'
        calUid: string
        itemUid: string
        baseRaw: string
        occStart: Date
        allDay: boolean
        patch: VEventPatch
      }
    | {
        action: 'delete'
        calUid: string
        itemUid: string
        baseRaw: string
        occStart: Date
        allDay: boolean
      }
    | null
  >(null)

  // Sync one calendar: start from whatever we already have for it
  // (memory/snapshot), then apply a stoken delta from the server.
  const syncCalendar = useCallback(
    async (uid: string, signal: AbortSignal, seed: EventItem[]) => {
      const acc = new Map(seed.map((e) => [e.itemUid, e]))
      let fromStoken = stokenRef.current.get(uid)
      // Cold (no memory seed): try the disk snapshot for an instant paint
      // and a stoken to delta-sync from.
      if (acc.size === 0 && !fromStoken) {
        const snap = await loadCalSnapshot(uid)
        if (snap && !signal.aborted) {
          for (const e of snap.events) acc.set(e.itemUid, e)
          fromStoken = snap.stoken
          const seeded = [...acc.values()]
          setEventsByCal((prev) => new Map(prev).set(uid, seeded))
          // Seed the in-memory freshness map from disk so the global
          // sync-status indicator reflects calendar age even if the
          // calendar view hasn't run a network sync this session yet.
          getCalMemory().lastSyncedAt.set(uid, snap.lastSyncedAt)
        }
      }
      const res = await listEventItems(uid, {
        signal,
        fromStoken,
        onBatch: (batch) => {
          if (signal.aborted) return
          for (const e of batch) acc.set(e.itemUid, e)
          setEventsByCal((prev) =>
            new Map(prev).set(uid, [...acc.values()]),
          )
        },
      })
      if (signal.aborted) return
      for (const removed of res.removed) acc.delete(removed)
      const finalList = [...acc.values()]
      // If the event open in the editor changed on the server, flag it
      // so the composer can warn rather than silently diverge.
      const eb = editBaseRef.current
      if (eb) {
        const fresh = finalList.find((e) => e.itemUid === eb.itemUid)
        if (fresh && fresh.event.raw !== eb.raw) setServerChanged(true)
      }
      setEventsByCal((prev) => new Map(prev).set(uid, finalList))
      stokenRef.current.set(uid, res.stoken)
      const now = Date.now()
      getCalMemory().lastSyncedAt.set(uid, now)
      setLastCalSync(now)
      await saveCalSnapshot({
        version: 1,
        uid,
        events: finalList,
        stoken: res.stoken,
        lastSyncedAt: now,
      })
    },
    [],
  )

  // Force a per-calendar sync from the sidebar's ↻ button. Tracks
  // loading state per uid for the row spinner; failures are swallowed
  // (the next periodic sync will retry).
  const handleSyncCalendar = useCallback(
    async (uid: string) => {
      // Ref-based dedupe keeps this callback stable and prevents two remote
      // invalidations arriving in the same render from starting twins.
      if (syncingUidsRef.current.has(uid)) return
      syncingUidsRef.current.add(uid)
      setSyncingUids(new Set(syncingUidsRef.current))
      const ac = new AbortController()
      try {
        await syncCalendar(
          uid,
          ac.signal,
          getCalMemory().eventsByCal.get(uid) ?? [],
        )
        // A successful manual sync clears any standing sync-error banner.
        setSyncError(null)
      } catch (e) {
        if ((e as { name?: string })?.name !== 'AbortError') {
          setSyncError(describeCalError(e, 'Calendar sync'))
          logSyncFailure(
            'calendar',
            e instanceof Error ? e.message : String(e),
          )
        }
      } finally {
        syncingUidsRef.current.delete(uid)
        setSyncingUids(new Set(syncingUidsRef.current))
      }
    },
    [syncCalendar],
  )

  // Sync every live (non-deleted) calendar — the sidebar's module-level
  // ↻ button. handleSyncCalendar dedupes already-in-flight uids.
  const handleSyncAllCalendars = useCallback(() => {
    const live = (calendars ?? []).filter((c) => !c.isDeleted)
    for (const c of live) void handleSyncCalendar(c.uid)
  }, [calendars, handleSyncCalendar])

  // Push calendar-module sync state into the global SyncStatusPill.
  useEffect(() => {
    setModuleSyncing('calendar', syncingUids.size > 0)
  }, [syncingUids])

  // OS "Open with → ete-sthetic" handoff. App.tsx switches to the
  // calendar module and dispatches ICS_OPEN_EVENT with the argv path;
  // we read the file and open the picker (same modal drag-drop and
  // paste use). Single source of truth for "an .ics arrived from
  // anywhere": the ImportIcsModal.
  useEffect(() => {
    const onOpen = async (e: Event) => {
      const detail = (e as CustomEvent<IcsOpenDetail>).detail
      if (!detail?.path) return
      try {
        const text = await readTextFile(detail.path)
        const candidates = parseIcsCandidates(text)
        if (candidates.length === 0) {
          setNotice('No events found in that file')
          return
        }
        setImporting(candidates)
      } catch (err) {
        setNotice(
          `Couldn't open .ics: ${err instanceof Error ? err.message : String(err)}`,
        )
      }
    }
    window.addEventListener(ICS_OPEN_EVENT, onOpen)
    return () => window.removeEventListener(ICS_OPEN_EVENT, onOpen)
  }, [])
  // Sync-all handler: fan out per-calendar syncs. handleSyncCalendar
  // dedupes via syncingUids so calling it on an already-syncing uid
  // is a no-op.
  useEffect(() => {
    const syncAll = async () => {
      const live = calendars ? calendars.filter((c) => !c.isDeleted) : []
      await Promise.all(live.map((c) => handleSyncCalendar(c.uid)))
    }
    return registerSyncAllHandler('calendar', syncAll)
  }, [calendars, handleSyncCalendar])

  // Cross-window invalidation: when another ete-sthetic window writes to
  // a calendar we already have cached, delta-sync that calendar. Syncs
  // themselves do not broadcast, so this cannot ping-pong.
  useEffect(() => {
    let cancelled = false
    let cleanup: (() => void) | undefined
    onCollectionChanged('calendar', (uid) => {
      if (cancelled) return
      if (!getCalMemory().eventsByCal.has(uid)) return
      void handleSyncCalendar(uid)
    }).then(
      (unlisten) => {
        if (cancelled) unlisten()
        else cleanup = unlisten
      },
      () => {
        // Event plumbing unavailable — sync will still happen on next
        // periodic / focus refresh.
      },
    )
    return () => {
      cancelled = true
      cleanup?.()
    }
  }, [handleSyncCalendar])

  const loadAll = useCallback(async () => {
    loadAbort.current?.abort()
    const ac = new AbortController()
    loadAbort.current = ac
    // Starting a fresh load clears any standing error; it re-sets below
    // if this attempt also fails.
    setSyncError(null)
    try {
      const mem = getCalMemory()
      let cals = mem.calendars
      if (!cals) {
        // Cold start: hydrate the calendars LIST from disk first so the
        // sidebar / grid render immediately. The network listCalendars
        // below reconciles afterward (pruning orphans, updating names).
        // Without this, `calendars` stays null until the network call
        // resolves, so the grid shows nothing even though events are
        // already cached per-calendar on disk.
        const cached = await loadCalendarsList()
        if (!ac.signal.aborted && cached && cached.length > 0) {
          setCalendars((cur) => cur ?? cached)
          cals = cached
        }
        const fresh = await listCalendars({
          includeDeleted: readBool(SHOW_DELETED_CALS_KEY),
        })
        if (ac.signal.aborted) return
        cals = fresh
        setCalendars(() => cals)
      }
      // Only live calendars are synced — tombstones have no events to
      // pull and the server rejects item listing on a deleted collection.
      const live = cals.filter((c) => !c.isDeleted)
      setLoadingCount(() => live.length)
      await Promise.all(
        live.map((c) =>
          syncCalendar(
            c.uid,
            ac.signal,
            mem.eventsByCal.get(c.uid) ?? [],
          )
            .catch((e) => {
              if (
                ac.signal.aborted ||
                (e as { name?: string })?.name === 'AbortError'
              )
                return
              setSyncError(describeCalError(e, 'Calendar sync'))
              logSyncFailure(
                'calendar',
                e instanceof Error ? e.message : String(e),
              )
            })
            .finally(() => {
              if (!ac.signal.aborted)
                setLoadingCount((n) => Math.max(0, n - 1))
            }),
        ),
      )
      // Tasks overlay: load alongside (failures are non-fatal — the
      // calendar still works without tasks).
      loadCalTasks(ac.signal)
        .then((t) => {
          if (!ac.signal.aborted) setTasks(() => t)
        })
        .catch(() => {})
      // Birthdays overlay: same pattern. Skipped when contacts is the
      // only data source we don't yet have anything for — loadCalBirthdays
      // prefers the contacts module's warm cache and falls back to a
      // direct etebase fetch otherwise. Failures are non-fatal.
      loadCalBirthdays(ac.signal)
        .then((b) => {
          if (!ac.signal.aborted) setBirthdays(() => b)
        })
        .catch(() => {})
      patchCalMemory({ warmed: true })
    } catch (e) {
      if (ac.signal.aborted) return
      setSyncError(describeCalError(e, 'Loading calendars'))
      logSyncFailure('calendar', e instanceof Error ? e.message : String(e))
    }
  }, [syncCalendar])

  useEffect(() => {
    void loadAll()
    return () => loadAbort.current?.abort()
  }, [loadAll])

  // VALARM reminders (roadmap U2). Idempotent + reads calstore, so it keeps
  // firing after this view unmounts; it's torn down on logout instead.
  useEffect(() => {
    startAlarmScheduler()
  }, [])

  // Subscription background refresh. On mount: fetch every subscription
  // that's stale (no `lastSyncedAt` or older than its `refreshMinutes`
  // window). Then poll every minute to catch any that age past the
  // threshold while the calendar stays open. `refreshMinutes <= 0`
  // means "manual only" — skip.
  useEffect(() => {
    const tick = () => {
      const now = Date.now()
      for (const sub of subscriptions) {
        if (sub.refreshMinutes <= 0) continue
        if (syncingSubIds.has(sub.id)) continue
        const age =
          sub.lastSyncedAt === null
            ? Infinity
            : (now - sub.lastSyncedAt) / 60_000
        if (age >= sub.refreshMinutes) {
          void fetchSubscription(sub.id)
        }
      }
    }
    tick()
    const handle = window.setInterval(tick, 60_000)
    return () => window.clearInterval(handle)
    // syncingSubIds intentionally excluded — it churns once per fetch
    // and would cause the interval to be rebuilt repeatedly; the tick
    // re-reads the latest value through the closure each call.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [subscriptions, fetchSubscription])

  // Inline-rename a calendar from the sidebar.
  const handleRenameCalendar = useCallback(
    async (uid: string, name: string) => {
      const trimmed = name.trim()
      if (!trimmed) return
      // Optimistic: update the local list immediately so the rename feels
      // instant; reconcile from the server response.
      setCalendars((cur) =>
        cur
          ? cur.map((c) => (c.uid === uid ? { ...c, name: trimmed } : c))
          : cur,
      )
      try {
        const updated = await updateCollectionMeta(uid, { name: trimmed })
        setCalendars((cur) =>
          cur ? cur.map((c) => (c.uid === uid ? updated : c)) : cur,
        )
      } catch (e) {
        setNotice(
          `Rename failed: ${e instanceof Error ? e.message : String(e)}`,
        )
      }
    },
    [],
  )

  // Recolour a calendar (EteSync stores `color` in collection meta). Pass
  // undefined to clear it back to the app accent. Optimistic, like rename.
  const handleSetCalendarColor = useCallback(
    async (uid: string, color: string | undefined) => {
      setCalendars((cur) =>
        cur ? cur.map((c) => (c.uid === uid ? { ...c, color } : c)) : cur,
      )
      try {
        const updated = await updateCollectionMeta(uid, { color })
        setCalendars((cur) =>
          cur ? cur.map((c) => (c.uid === uid ? updated : c)) : cur,
        )
      } catch (e) {
        setNotice(
          `Couldn't change colour: ${e instanceof Error ? e.message : String(e)}`,
        )
      }
    },
    [],
  )

  // ICS export (roadmap U3): merge a calendar's events into one .ics and
  // write it wherever the user picks.
  const handleExportCalendar = useCallback(
    async (uid: string) => {
      if (ioBusy.current) return
      const cal = calendars?.find((c) => c.uid === uid)
      const events = eventsByCal.get(uid) ?? []
      try {
        ioBusy.current = true
        const safeName =
          (cal?.name ?? 'calendar').replace(/[^\w.-]+/g, '_') || 'calendar'
        const path = await saveDialog({
          defaultPath: `${safeName}.ics`,
          filters: [{ name: 'iCalendar', extensions: ['ics'] }],
        })
        if (!path) return
        await writeTextFile(path, buildIcs(events))
        setNotice(
          `Exported ${events.length} event${events.length === 1 ? '' : 's'}`,
        )
      } catch (e) {
        setNotice(
          `Export failed: ${e instanceof Error ? e.message : String(e)}`,
        )
      } finally {
        ioBusy.current = false
      }
    },
    [calendars, eventsByCal],
  )

  // ICS import (roadmap U3): split a picked .ics into per-event VCALENDARs
  // and upload each into the target calendar, then resync so they appear.
  const handleImportCalendar = useCallback(
    async (uid: string) => {
      if (ioBusy.current) return
      if (isCalLocked(uid)) {
        setNotice('This calendar is locked. Unlock it to import events.')
        return
      }
      try {
        ioBusy.current = true
        const picked = await openDialog({
          multiple: false,
          directory: false,
          filters: [{ name: 'iCalendar', extensions: ['ics', 'ical', 'ifb'] }],
        })
        const path = Array.isArray(picked) ? picked[0] : picked
        if (!path) return
        const parts = splitIcs(await readTextFile(path))
        if (parts.length === 0) {
          setNotice('No events found in that file')
          return
        }
        importCancelRef.current = false
        let added = 0
        let failed = 0
        const log: ImportLogEntry[] = []
        setImportState({
          total: parts.length,
          done: 0,
          added: 0,
          updated: 0,
          failed: 0,
          log: [],
          expanded: false,
          status: 'running',
        })
        for (const part of parts) {
          if (importCancelRef.current) break
          const ev = parseVEvent(part)
          const summary = ev?.summary || '(no title)'
          const when = fmtImportWhen(ev?.start, ev?.allDay ?? false)
          try {
            await createEventRaw(uid, part)
            added++
            log.push({ summary, when, outcome: 'added' })
          } catch (err) {
            failed++
            log.push({
              summary,
              when,
              outcome: 'failed',
              error: err instanceof Error ? err.message : String(err),
            })
          }
          setImportState((s) =>
            s
              ? {
                  ...s,
                  done: added + failed,
                  added,
                  failed,
                  log: [...log],
                }
              : s,
          )
        }
        const cancelled = importCancelRef.current
        try {
          await syncCalendar(
            uid,
            new AbortController().signal,
            eventsByCal.get(uid) ?? [],
          )
        } catch {
          // A failed resync only delays visibility until the next sync.
        }
        setImportState((s) =>
          s
            ? { ...s, status: cancelled ? 'cancelled' : 'finished' }
            : s,
        )
      } catch (e) {
        setImportState(null)
        setNotice(
          `Import failed: ${e instanceof Error ? e.message : String(e)}`,
        )
      } finally {
        ioBusy.current = false
      }
    },
    [eventsByCal, syncCalendar, isCalLocked],
  )

  // Quick-add commit: writes each candidate from the drag-drop /
  // paste flows into the target calendar, replacing existing items
  // when the UID already lives there (iTIP UPDATE semantics) and
  // inserting otherwise.
  const handleImportCandidates = useCallback(
    async (target: string, plan: ImportPlanEntry[]): Promise<void> => {
      if (isCalLocked(target)) {
        setImporting(null)
        setNotice('This calendar is locked. Unlock it to import events.')
        return
      }
      // Close the picker up front so the progress panel is visible, then
      // walk the plan one event at a time, updating progress as we go.
      setImporting(null)
      importCancelRef.current = false
      let added = 0
      let updated = 0
      let failed = 0
      const log: ImportLogEntry[] = []
      setImportState({
        total: plan.length,
        done: 0,
        added: 0,
        updated: 0,
        failed: 0,
        log: [],
        expanded: false,
        status: 'running',
      })
      for (const entry of plan) {
        if (importCancelRef.current) break
        const ev = entry.candidate.event
        const summary = ev.summary || '(no title)'
        const when = fmtImportWhen(ev.start, ev.allDay)
        try {
          if (entry.replacesItemUid) {
            await replaceEventRaw(
              target,
              entry.replacesItemUid,
              entry.candidate.raw,
            )
            updated++
            log.push({ summary, when, outcome: 'updated' })
          } else {
            await createEventRaw(target, entry.candidate.raw)
            added++
            log.push({ summary, when, outcome: 'added' })
          }
        } catch (err) {
          failed++
          log.push({
            summary,
            when,
            outcome: 'failed',
            error: err instanceof Error ? err.message : String(err),
          })
        }
        setImportState((s) =>
          s
            ? {
                ...s,
                done: added + updated + failed,
                added,
                updated,
                failed,
                log: [...log],
              }
            : s,
        )
      }
      const cancelled = importCancelRef.current
      try {
        await syncCalendar(
          target,
          new AbortController().signal,
          eventsByCal.get(target) ?? [],
        )
      } catch {
        // A failed resync only delays visibility until the next sync.
      }
      setImportState((s) =>
        s ? { ...s, status: cancelled ? 'cancelled' : 'finished' } : s,
      )
    },
    [eventsByCal, syncCalendar, isCalLocked],
  )

  useEffect(() => {
    if (!notice) return
    const t = setTimeout(() => setNotice(null), 4000)
    return () => clearTimeout(t)
  }, [notice])

  // Mirror render state into the process-lifetime cache so an unmount
  // (module switch) doesn't lose it. Not a setState — safe in an effect.
  useEffect(() => {
    patchCalMemory({
      calendars,
      eventsByCal,
      stokenByCal: stokenRef.current,
      hidden,
      lockedCals,
      view,
      anchorMs: anchor.getTime(),
      tasks,
      showTasks,
      birthdays,
      showBirthdays,
      hiddenBdayCategories,
      subscriptions,
      eventsBySub,
      hiddenSubs,
    })
  }, [
    calendars,
    eventsByCal,
    hidden,
    lockedCals,
    view,
    anchor,
    tasks,
    showTasks,
    birthdays,
    showBirthdays,
    hiddenBdayCategories,
    subscriptions,
    eventsBySub,
    hiddenSubs,
  ])

  // Persist the calendars list to disk whenever it changes, so the next
  // cold start can hydrate from it (see loadAll above). Create/delete/
  // rename optimistically mutate `calendars`, so this mirror keeps the
  // disk cache in lockstep without each call site remembering to call
  // saveCalendarsList.
  useEffect(() => {
    if (calendars && calendars.length > 0) {
      void saveCalendarsList(calendars)
    }
  }, [calendars])

  const colorByCal = useMemo(() => {
    const map = new Map<string, string>()
    for (const c of calendars ?? []) map.set(c.uid, c.color ?? ACCENT)
    return map
  }, [calendars])

  const { visibleEvents, colorByItem, calByItem } = useMemo(() => {
    const evs: EventItem[] = []
    const colors = new Map<string, string>()
    const cals = new Map<string, string>()
    // Tombstoned calendars (deleted in this or another client) must not
    // render their events on the grid even while their cached events
    // linger in eventsByCal or the "show deleted" toggle surfaces the row.
    const deletedUids = new Set(
      (calendars ?? []).filter((c) => c.isDeleted).map((c) => c.uid),
    )
    for (const [uid, list] of eventsByCal) {
      if (hidden.has(uid) || deletedUids.has(uid)) continue
      const col = colorByCal.get(uid) ?? ACCENT
      for (const it of list) {
        evs.push(it)
        colors.set(it.itemUid, col)
        cals.set(it.itemUid, uid)
      }
    }
    // Subscriptions live in their own map but render alongside
    // etebase events. Per-source colour comes from the subscription
    // itself (defaulting to the app accent). Subscription event uids
    // collide with etebase uids only if both stores include the same
    // VEVENT UID — unlikely in practice and the visual is the same
    // either way (events are read-only from the subscription side).
    for (const sub of subscriptions) {
      if (hiddenSubs.has(sub.id)) continue
      const list = eventsBySub.get(sub.id)
      if (!list) continue
      const col = sub.color || ACCENT
      for (const it of list) {
        evs.push(it)
        colors.set(it.itemUid, col)
        cals.set(it.itemUid, sub.id)
      }
    }
    return { visibleEvents: evs, colorByItem: colors, calByItem: cals }
  }, [
    eventsByCal,
    hidden,
    colorByCal,
    subscriptions,
    eventsBySub,
    hiddenSubs,
    calendars,
  ])

  const colorFor = useCallback(
    (item: EventItem) => colorByItem.get(item.itemUid) ?? ACCENT,
    [colorByItem],
  )

  // Display timezone: the zone the calendar grid and labels render in
  // (Settings › Timezone; defaults to the system's). Events are stored
  // and synced as absolute data — this only re-projects the view, so
  // switching it is instant and lossless.
  const [dispTz, setDispTz] = useState<string>(() => displayTz())
  useEffect(() => {
    const onChange = () => setDispTz(displayTz())
    window.addEventListener(DISPLAY_TZ_CHANGED_EVENT, onChange)
    return () => window.removeEventListener(DISPLAY_TZ_CHANGED_EVENT, onChange)
  }, [])
  // With the system zone every render conversion below is an identity.
  const tzIsSystem = dispTz === systemTz()

  const today = useMemo(
    () => startOfDay(renderOf(new Date(), dispTz)),
    [dispTz],
  )
  // "Now" in render space (display-tz wall time as a pseudo-local Date).
  const renderNow = useCallback(
    () => renderOf(new Date(), dispTz),
    [dispTz],
  )
  // The true instant behind a render time. Timed tz-aware events store
  // absolute instants; their grid position is the display-zone wall,
  // so a drag/resize result converts back through the display zone.
  // Floating events keep their wall time verbatim in every zone, so
  // their render time already is the stored wall time.
  const trueTime = useCallback(
    (tzid: string | undefined, d: Date): Date =>
      tzid ? instantOfRender(d, dispTz) : d,
    [dispTz],
  )

  const { rangeStart, rangeEnd, dayRange, monthDays } = useMemo(() => {
    if (view === 'year') {
      const y = anchor.getFullYear()
      return {
        rangeStart: new Date(y, 0, 1),
        rangeEnd: new Date(y + 1, 0, 1),
        dayRange: [] as Date[],
        monthDays: [] as Date[],
      }
    }
    if (view === 'month') {
      const md = monthGridDays(anchor)
      return {
        rangeStart: md[0],
        rangeEnd: addDays(md[md.length - 1], 1),
        dayRange: [] as Date[],
        monthDays: md,
      }
    }
    const r = viewDayRange(view, anchor)
    return {
      rangeStart: r.start,
      rangeEnd: r.end,
      dayRange: r.days,
      monthDays: [] as Date[],
    }
  }, [view, anchor])

  // Day range the archive needs for the current view. Year view has no
  // weather cells, so there's nothing to load or backfill.
  const visibleArchiveRange = useMemo(() => {
    if (view === 'year') return null
    return { start: dayKey(rangeStart), end: dayKey(addDays(rangeEnd, -1)) }
  }, [view, rangeStart, rangeEnd])

  // Load stored history for the visible range whenever the range or the
  // active archive scope changes.
  useEffect(() => {
    if (!weatherArchiveScope || !visibleArchiveRange) return
    let cancelled = false
    void loadWeatherArchive(
      weatherArchiveScope,
      visibleArchiveRange.start,
      visibleArchiveRange.end,
    )
      .then((result) => {
        if (cancelled) return
        setArchivedDaily(result.daily)
        setArchivedHourly(result.hourly)
      })
      .catch(() => {})
    return () => {
      cancelled = true
    }
  }, [weatherArchiveScope, visibleArchiveRange])

  // Backfill older visible days from the Open-Meteo archive API. Runs at
  // most once per scope + range; the archive lags real time by a few
  // days, so recent dates are left to the live forecast.
  const archiveBackfillRef = useRef('')
  useEffect(() => {
    if (!weatherArchiveScope || !visibleArchiveRange) return
    if (weatherArchiveScope.provider !== 'open-meteo') return
    const endLimit = dayKey(
      addDays(startOfDay(new Date()), -WEATHER_ARCHIVE_DELAY_DAYS),
    )
    const start = visibleArchiveRange.start
    const end =
      visibleArchiveRange.end < endLimit ? visibleArchiveRange.end : endLimit
    if (start > end) return
    const key = `${weatherArchiveScopeKey(weatherArchiveScope)}|${start}|${end}`
    if (archiveBackfillRef.current === key) return
    archiveBackfillRef.current = key
    const ac = new AbortController()
    void backfillWeatherArchive(weatherArchiveScope, start, end, ac.signal)
      .then((result) => {
        if (ac.signal.aborted) return
        setArchivedDaily((prev) => mergeDaily(prev, result.daily))
        setArchivedHourly((prev) => mergeHourly(prev, result.hourly))
      })
      .catch(() => {
        if (archiveBackfillRef.current === key) archiveBackfillRef.current = ''
      })
    return () => ac.abort()
  }, [weatherArchiveScope, visibleArchiveRange])

  // Per-day visible window + union range for the day/week/3day views. Each
  // day shows [startH, endH] (endH past 24 extends into the next day). The
  // union across displayed days defines the time-grid's band; the per-day
  // zigzag overlay shades the parts of that band outside each day's own
  // window. `wakeH`/`sleepH` mirror the window's start/end so TimeGrid's
  // existing overlay code reads them unchanged.
  const { nightByDay, visibleStartH, visibleEndH } = useMemo(() => {
    const empty = {
      nightByDay: [] as { wakeH: number; sleepH: number }[],
      visibleStartH: 0,
      visibleEndH: 24,
    }
    if (!dayWindowOn || dayRange.length === 0) return empty
    const perDay = dayRange.map((d) => {
      const dow = d.getDay()
      const weekend = dow === 0 || dow === 6
      const w = weekendWindowOn && weekend ? weekendWindow : dayWindow
      const wakeH = Math.max(0, Math.min(23, w.startH))
      const sleepH = Math.max(wakeH + 1, Math.min(MAX_END_H, w.endH))
      return { wakeH, sleepH }
    })
    // Union across the displayed days so no day's events are ever hidden:
    // show from the earliest start to the latest end.
    let vs = MAX_END_H
    let ve = 0
    for (const a of perDay) {
      if (a.wakeH < vs) vs = a.wakeH
      if (a.sleepH > ve) ve = a.sleepH
    }
    if (vs >= ve) return empty
    // A day contributes a shaded band when its own window is narrower than
    // the union (morning before its start, or evening after its end).
    const hasBands = perDay.some((a) => a.wakeH > vs || a.sleepH < ve)
    // Nothing trimmed, nothing extended, and every day shares the window →
    // no clip and no overlay needed.
    if (vs <= 0 && ve <= 24 && !hasBands) return empty
    return { nightByDay: perDay, visibleStartH: vs, visibleEndH: ve }
  }, [dayRange, dayWindowOn, dayWindow, weekendWindowOn, weekendWindow])
  // Hours past midnight currently shown below each day column.
  const extendH = Math.max(0, visibleEndH - 24)

  // Expand recurring events into per-occurrence instances within the
  // visible range, then bucket by day.
  const expanded = useMemo(
    () => expandEvents(visibleEvents, rangeStart, rangeEnd),
    [visibleEvents, rangeStart, rangeEnd],
  )
  // Re-project tz-aware events into the display timezone. The grid does
  // wall-clock math on system-local Dates, so the "render" item carries
  // the display-zone wall time written into a system-local Date.
  // Floating events pass through unchanged — their wall time is what
  // renders, in every zone. With the system zone this is an identity,
  // so the default path is untouched.
  const rendered = useMemo(() => {
    if (tzIsSystem) return expanded
    return expanded.map((it) => {
      const { tzid, start, end } = it.event
      if (!tzid || !start) return it
      return {
        ...it,
        event: {
          ...it.event,
          start: renderOf(start, dispTz),
          end: end ? renderOf(end, dispTz) : end,
        },
      }
    })
  }, [expanded, tzIsSystem, dispTz])
  const byDay = useMemo(
    () => bucketByDay(rendered, rangeStart, rangeEnd),
    [rendered, rangeStart, rangeEnd],
  )

  // Tasks-with-due bucketed by their due day (when the overlay is on).
  const tasksByDay = useMemo(() => {
    const map = new Map<string, CalTask[]>()
    if (!showTasks) return map
    for (const t of tasks) {
      const k = dayKey(startOfDay(t.due))
      const arr = map.get(k)
      if (arr) arr.push(t)
      else map.set(k, [t])
    }
    return map
  }, [tasks, showTasks])

  // Birthdays projected onto each calendar day in the visible range.
  // Each BDAY has a recurring month/day; we instantiate it once per
  // visible year so a multi-month grid shows the right entries on the
  // right cells. Hidden categories filtered out here so the grid
  // doesn't even know they exist.
  const birthdaysByDay = useMemo(() => {
    const map = new Map<string, CalBirthday[]>()
    if (!showBirthdays || birthdays.length === 0) return map
    const visible = birthdays.filter((b) =>
      isBdayVisible(b, hiddenBdayCategories),
    )
    if (visible.length === 0) return map
    // Collect the distinct years the grid actually shows. Month / year
    // views span at most two calendar years; this is a small set.
    const years = new Set<number>()
    let cursor = new Date(rangeStart)
    while (cursor.getTime() < rangeEnd.getTime()) {
      years.add(cursor.getFullYear())
      cursor = new Date(cursor.getTime() + 24 * 60 * 60 * 1000 * 28)
    }
    years.add(new Date(rangeEnd.getTime() - 1).getFullYear())
    for (const year of years) {
      for (const b of visible) {
        const d = new Date(year, b.month - 1, b.day)
        // JS rolls Feb 29 of non-leap years over to Mar 1; if so, skip
        // (better than silently moving the birthday).
        if (d.getMonth() !== b.month - 1 || d.getDate() !== b.day) continue
        if (d.getTime() < rangeStart.getTime()) continue
        if (d.getTime() >= rangeEnd.getTime()) continue
        const k = dayKey(d)
        const arr = map.get(k)
        if (arr) arr.push(b)
        else map.set(k, [b])
      }
    }
    return map
  }, [
    birthdays,
    showBirthdays,
    hiddenBdayCategories,
    rangeStart,
    rangeEnd,
  ])

  // Categories present in the loaded birthdays — used by the calendar
  // settings popover to render the per-category checklist.
  const bdayCategories = useMemo(
    () => bdayCategoriesIndex(birthdays),
    [birthdays],
  )

  const openBirthday = useCallback((b: CalBirthday) => {
    window.dispatchEvent(
      new CustomEvent<ContactOpenDetail>(CONTACT_OPEN_EVENT, {
        detail: {
          bookUid: b.bookUid,
          contactItemUid: b.contactItemUid,
        },
      }),
    )
  }, [])

  const goToday = useCallback(() => {
    const td = startOfDay(renderNow())
    setAnchor(td)
    setSelected(td)
  }, [renderNow])
  // Toolbar ‹/›: page the view by its natural unit, carrying the
  // keyboard cursor (selected) along — same rule as Shift+arrows, so
  // the highlight never desyncs from the visible page.
  const step = useCallback(
    (dir: 1 | -1) => {
      setAnchor((a) => stepAnchor(view, a, dir))
      setSelected((s) => stepAnchor(view, s, dir))
    },
    [view],
  )
  // Click a day: jump the view AND move the keyboard cursor there.
  // The cursor (selected) must follow the click, or the next arrow
  // keypress computes `addDays(selected, delta)` from the STALE cursor
  // and snaps the user back to "one day from where they were previously
  // started" — the symptom that drove this fix.
  const pickDay = useCallback((d: Date) => {
    const nd = startOfDay(d)
    setAnchor(nd)
    setSelected(nd)
    setView('day')
  }, [])
  const pickMonth = useCallback(
    (mo: number) => {
      const nd = new Date(anchor.getFullYear(), mo, 1)
      setAnchor(nd)
      setSelected(nd)
      setView('month')
    },
    [anchor],
  )
  const toggleCal = useCallback((uid: string) => {
    setHidden((prev) => {
      const next = new Set(prev)
      if (next.has(uid)) next.delete(uid)
      else next.add(uid)
      return next
    })
  }, [])

  // Batch visibility ops surfaced by the sidebar's "Show all" / "Hide
  // all" buttons. Hide-all puts every uid into `hidden`; show-all
  // clears the set. Both are local state — the etebase collections
  // themselves don't carry a "hidden" flag.
  const showAllCalendars = useCallback(() => {
    setHidden(new Set())
  }, [])
  const hideAllCalendars = useCallback(() => {
    setHidden(new Set((calendars ?? []).map((c) => c.uid)))
  }, [calendars])

  // Create a new local calendar from the sidebar "+ New" affordance.
  // Reuses the same refresh path as the initial list load so the new
  // row appears once the server confirms — no optimistic placeholder
  // for now (mirrors the calendar module's existing simpler model;
  // tasks does the optimistic dance but the calendar doesn't have
  // the same scaffolding yet).
  const handleCreateCalendar = useCallback(
    async (name: string) => {
      try {
        await createCalendar(name)
        const next = await listCalendars({ includeDeleted: showDeletedCals })
        setCalendars(next)
      } catch (e) {
        setNotice(
          `Couldn't create calendar: ${e instanceof Error ? e.message : String(e)}`,
        )
      }
    },
    [showDeletedCals],
  )

  // Flip the "show deleted" pref and re-list with/without tombstones.
  // A lightweight re-list (no resync) — deleted calendars carry no
  // events to pull, and live calendars are already in eventsByCal.
  const toggleShowDeletedCals = useCallback(() => {
    setShowDeletedCals((v) => {
      const next = !v
      writeBool(SHOW_DELETED_CALS_KEY, next)
      listCalendars({ includeDeleted: next })
        .then(setCalendars)
        .catch((e) =>
          setNotice(
            `Couldn't refresh calendars: ${
              e instanceof Error ? e.message : String(e)
            }`,
          ),
        )
      return next
    })
  }, [])

  // Open the delete confirmation for a calendar (soft delete → tombstone,
  // matching the tasks module and other EteSync clients).
  const handleDeleteCalendar = useCallback(
    (uid: string) => {
      const cal = (calendars ?? []).find((c) => c.uid === uid)
      if (!cal || cal.isDeleted) return
      setDeletingCal({ uid, name: cal.name })
    },
    [calendars],
  )

  const confirmDeleteCalendar = useCallback(async () => {
    const target = deletingCal
    setDeletingCal(null)
    if (!target) return
    const uid = target.uid
    try {
      await deleteCollection(uid)
      // Drop the deleted calendar's cached events so they vanish from the
      // grid immediately (the isDeleted guard in visibleEvents is a
      // belt-and-braces backstop for tombstones surfaced via the toggle).
      setEventsByCal((prev) => {
        if (!prev.has(uid)) return prev
        const next = new Map(prev)
        next.delete(uid)
        return next
      })
      // Re-list so the row either disappears (toggle off) or flips to a
      // read-only tombstone (toggle on).
      const next = await listCalendars({ includeDeleted: showDeletedCals })
      setCalendars(next)
    } catch (e) {
      setNotice(
        `Couldn't delete calendar: ${
          e instanceof Error ? e.message : String(e)
        }`,
      )
    }
  }, [deletingCal, showDeletedCals])

  // Quick-complete a task from the calendar (optimistic).
  const toggleTask = useCallback(async (t: CalTask) => {
    const nextStatus =
      t.status === 'COMPLETED' ? 'NEEDS-ACTION' : 'COMPLETED'
    setTasks((prev) =>
      prev.map((x) =>
        x.itemUid === t.itemUid ? { ...x, status: nextStatus } : x,
      ),
    )
    try {
      await toggleComplete(t.colUid, t.itemUid, t.status)
    } catch {
      // Roll back on failure.
      setTasks((prev) =>
        prev.map((x) =>
          x.itemUid === t.itemUid ? { ...x, status: t.status } : x,
        ),
      )
    }
  }, [])

  // Calendars the user can write to, in the same order as the sidebar
  // (so the composer's "Add to" dropdown follows the chosen sort). Locked
  // and deleted calendars are excluded — neither is a valid target. Also
  // the cycle pool for Ctrl+↑/↓ (selected-calendar cycling).
  const writableCalendars = useMemo(
    () =>
      (sortedCalendars ?? []).filter(
        (c) => !c.isDeleted && !isCalLocked(c.uid),
      ),
    [sortedCalendars, isCalLocked],
  )

  // Target for new events: the user's chosen default if it's writable,
  // otherwise the first visible writable calendar, otherwise the first
  // writable one. Locked calendars never qualify. Also the "selected"
  // calendar that Ctrl+↑/↓ cycles and Ctrl+Shift+S syncs.
  const defaultCalUid =
    (defaultCalPref &&
      writableCalendars.find((c) => c.uid === defaultCalPref)?.uid) ||
    writableCalendars.find((c) => !hidden.has(c.uid))?.uid ||
    writableCalendars[0]?.uid ||
    ''

  // Keyboard shortcuts. Disabled while a modal owns the keyboard or focus
  // is in a form field. Arrow keys move the selected day and the view
  // pages to keep it visible; Shift+arrow pages by the view's unit.
  // Ctrl+↑/↓ cycles the selected (default) calendar in the sidebar —
  // which becomes the target for new events and for Ctrl+Shift+S.
  useEffect(() => {
    if (composer || conflict) return
    const handler = (e: KeyboardEvent) => {
      const t = e.target as HTMLElement | null
      if (
        t &&
        (t.tagName === 'INPUT' ||
          t.tagName === 'TEXTAREA' ||
          t.tagName === 'SELECT' ||
          t.isContentEditable)
      )
        return

      // Ctrl/Cmd+Shift+S → sync the SELECTED calendar only. Mirrors the
      // tasks module's `sync.active` (which syncs the active task list).
      // Ctrl/Cmd+Alt+S (handled in App) syncs every calendar — keep that.
      if (matchesBinding(e, 'sync.active')) {
        e.preventDefault()
        if (defaultCalUid) void handleSyncCalendar(defaultCalUid)
        return
      }

      // Command shortcuts are Ctrl-prefixed across the app so bare letters
      // can be reserved for future typeahead (e.g. event search).
      if ((e.ctrlKey || e.metaKey) && !e.altKey && !e.shiftKey) {
        if (e.key === 't' || e.key === 'T') {
          e.preventDefault()
          const td = startOfDay(renderNow())
          setSelected(td)
          setAnchor(td)
          return
        }
        if (e.key === 'n' || e.key === 'N') {
          e.preventDefault()
          setComposer({ mode: 'new', date: selected })
          return
        }
        // Ctrl/Cmd+↑/↓ cycles the selected (default) calendar in the
        // sidebar — the calendar new events go into and Ctrl+Shift+S
        // syncs. The cycle pool is `writableCalendars` (excludes locked
        // + deleted), in sidebar sort order. Wraps. The ★ highlight and
        // the EventComposer's initial calendar follow automatically via
        // the existing `defaultCalUid` derivation.
        if (e.key === 'ArrowUp' || e.key === 'ArrowDown') {
          e.preventDefault()
          const pool = writableCalendars
          if (pool.length === 0) return
          const curIdx =
            defaultCalUid
              ? pool.findIndex((c) => c.uid === defaultCalUid)
              : -1
          const dir = e.key === 'ArrowDown' ? 1 : -1
          const nextIdx =
            curIdx < 0
              ? 0
              : (curIdx + dir + pool.length) % pool.length
          chooseDefaultCal(pool[nextIdx].uid)
          return
        }
      }

      if (e.metaKey || e.ctrlKey || e.altKey) return

      const viewByKey: Record<string, CalView> = {
        '1': 'day',
        '2': '3day',
        '3': 'week',
        '4': 'month',
        '5': 'year',
      }
      if (viewByKey[e.key]) {
        setView(viewByKey[e.key])
        return
      }

      const arrows: Record<string, number> = {
        ArrowLeft: -1,
        ArrowRight: 1,
        ArrowUp: -7,
        ArrowDown: 7,
      }
      const delta = arrows[e.key]
      if (delta === undefined) return
      e.preventDefault()

      if (e.shiftKey) {
        // Page by the view's natural unit AND carry the keyboard cursor
        // (selected) with it. Leaving `selected` behind made the ring
        // stay on the old week and the next plain arrow key snap the
        // view straight back — the cursor must follow the page.
        const dir = delta < 0 ? -1 : 1
        setAnchor((a) => stepAnchor(view, a, dir))
        setSelected((s) => stepAnchor(view, s, dir))
        return
      }

      const next = addDays(selected, delta)
      setSelected(next)
      // Page so `next` stays visible.
      if (view === 'year') {
        if (next.getFullYear() !== anchor.getFullYear())
          setAnchor(new Date(next.getFullYear(), 0, 1))
      } else if (view === 'month') {
        if (
          next.getMonth() !== anchor.getMonth() ||
          next.getFullYear() !== anchor.getFullYear()
        )
          setAnchor(new Date(next.getFullYear(), next.getMonth(), 1))
      } else {
        const r = viewDayRange(view, anchor)
        if (next < r.start || next >= r.end) setAnchor(next)
      }
    }
    window.addEventListener('keydown', handler)
    return () => window.removeEventListener('keydown', handler)
  }, [
    view,
    anchor,
    selected,
    composer,
    renderNow,
    conflict,
    defaultCalUid,
    writableCalendars,
    chooseDefaultCal,
    handleSyncCalendar,
  ])

  const handleCreate = useCallback(
    (calUid: string, args: NewVEventArgs) => {
      if (isCalLocked(calUid)) {
        setCreateErr('This calendar is locked. Unlock it to add events.')
        return
      }
      setCreateErr(null)
      setComposer(null)
      enqueueSave(`Saving “${args.summary || 'event'}”`, async () => {
        const created = await createEvent(calUid, args)
        // Optimistic insert. The disk snapshot picks this up on the next
        // background delta sync (the item comes back under its stoken);
        // the in-memory cache retains it immediately via the mirror effect
        // (and mirrorSavedEvent covers a module switch mid-save).
        setEventsByCal((prev) => {
          const next = new Map(prev)
          next.set(calUid, [...(next.get(calUid) ?? []), created])
          return next
        })
        mirrorSavedEvent(calUid, created.itemUid, created)
      })
    },
    [isCalLocked, enqueueSave, mirrorSavedEvent],
  )

  // Replace (or, with null, remove) an event in a calendar's list.
  const spliceEvent = useCallback(
    (calUid: string, itemUid: string, next: EventItem | null) => {
      setEventsByCal((prev) => {
        const list = prev.get(calUid) ?? []
        const updated = next
          ? list.map((e) => (e.itemUid === itemUid ? next : e))
          : list.filter((e) => e.itemUid !== itemUid)
        return new Map(prev).set(calUid, updated)
      })
    },
    [],
  )

  // Click an event → quick popover at the click point.
  const openEvent = useCallback(
    (item: EventItem, coords: { x: number; y: number }) => {
      const calUid = calByItem.get(item.itemUid)
      if (!calUid) return
      const isSub = subscriptions.some((s) => s.id === calUid)
      const locked = isCalLocked(calUid)
      setPopover({
        item,
        calUid,
        readOnly: isSub || locked,
        readOnlyReason: locked
          ? '🔒 Read-only — this calendar is locked.'
          : undefined,
        x: coords.x,
        y: coords.y,
      })
    },
    [calByItem, subscriptions, isCalLocked],
  )

  // Open the composer directly in edit mode (skipping the detail
  // popover), so an "Edit" action takes effect in a single click.
  const startEdit = useCallback((item: EventItem, calUid: string) => {
    setPopover(null)
    setEvtMenu(null)
    setCreateErr(null)
    editBaseRef.current = { itemUid: item.itemUid, raw: item.event.raw }
    setServerChanged(false)
    setComposer({ mode: 'edit', item, calUid })
  }, [])

  const editFromPopover = useCallback(() => {
    if (popover) startEdit(popover.item, popover.calUid)
  }, [popover, startEdit])

  // Stop tracking the edit baseline once the editor isn't in edit mode
  // (ref-only; safe in an effect).
  useEffect(() => {
    if (composer?.mode !== 'edit') editBaseRef.current = null
  }, [composer])

  // Discard local edits and reopen the editor on the server's version.
  const reloadEditing = useCallback(() => {
    const eb = editBaseRef.current
    if (!eb) return
    const calUid = calByItem.get(eb.itemUid)
    if (!calUid) return
    const fresh = (eventsByCal.get(calUid) ?? []).find(
      (e) => e.itemUid === eb.itemUid,
    )
    if (!fresh) return
    editBaseRef.current = { itemUid: fresh.itemUid, raw: fresh.event.raw }
    setServerChanged(false)
    setComposer({ mode: 'edit', item: fresh, calUid })
  }, [calByItem, eventsByCal])

  const closeComposer = useCallback(() => {
    editBaseRef.current = null
    setServerChanged(false)
    setCreateErr(null)
    setComposer(null)
  }, [])

  const handleUpdate = useCallback(
    (calUid: string, itemUid: string, patch: VEventPatch) => {
      if (isCalLocked(calUid)) {
        setCreateErr('This calendar is locked. Unlock it to edit events.')
        return
      }
      setCreateErr(null)
      setComposer(null)
      const ev = (getCalMemory().eventsByCal.get(calUid) ?? []).find(
        (e) => e.itemUid === itemUid,
      )
      enqueueSave(
        `Saving “${patch.summary ?? ev?.event.summary ?? 'event'}”`,
        async () => {
          try {
            const updated = await updateEvent(calUid, itemUid, patch)
            spliceEvent(calUid, itemUid, updated)
            mirrorSavedEvent(calUid, itemUid, updated)
          } catch (e) {
            if (e instanceof EventConflictError) {
              // Resolve the job (no chip error) — the conflict modal takes
              // over from here.
              setConflict({
                calUid,
                itemUid,
                localRaw: e.localRaw,
                serverRaw: e.serverRaw,
              })
              return
            }
            throw e
          }
        },
      )
    },
    [spliceEvent, isCalLocked, enqueueSave, mirrorSavedEvent],
  )

  // Edit-save: if the calendar changed, move the event first, then apply
  // field edits to the moved copy.
  const handleEditSave = useCallback(
    (
      origCalUid: string,
      itemUid: string,
      patch: VEventPatch,
      newCalUid: string,
    ) => {
      if (!newCalUid || newCalUid === origCalUid) {
        handleUpdate(origCalUid, itemUid, patch)
        return
      }
      if (isCalLocked(origCalUid) || isCalLocked(newCalUid)) {
        setCreateErr(
          'A locked calendar is involved. Unlock it to move this event.',
        )
        return
      }
      setCreateErr(null)
      setComposer(null)
      const ev = (getCalMemory().eventsByCal.get(origCalUid) ?? []).find(
        (e) => e.itemUid === itemUid,
      )
      enqueueSave(
        `Moving “${patch.summary ?? ev?.event.summary ?? 'event'}”`,
        async () => {
          const moved = await moveEventToCollection(
            origCalUid,
            newCalUid,
            itemUid,
          )
          spliceEvent(origCalUid, itemUid, null)
          mirrorSavedEvent(origCalUid, itemUid, null)
          setEventsByCal((prev) =>
            new Map(prev).set(newCalUid, [
              ...(prev.get(newCalUid) ?? []),
              moved,
            ]),
          )
          mirrorSavedEvent(newCalUid, moved.itemUid, moved)
          const updated = await updateEvent(newCalUid, moved.itemUid, patch)
          spliceEvent(newCalUid, moved.itemUid, updated)
          mirrorSavedEvent(newCalUid, moved.itemUid, updated)
        },
      )
    },
    [handleUpdate, spliceEvent, isCalLocked, enqueueSave, mirrorSavedEvent],
  )

  const handleDelete = useCallback(
    (calUid: string, itemUid: string) => {
      if (isCalLocked(calUid)) {
        setCreateErr('This calendar is locked. Unlock it to delete events.')
        return
      }
      setCreateErr(null)
      setComposer(null)
      const ev = (getCalMemory().eventsByCal.get(calUid) ?? []).find(
        (e) => e.itemUid === itemUid,
      )
      enqueueSave(`Deleting “${ev?.event.summary || 'event'}”`, async () => {
        await deleteEvent(calUid, itemUid)
        spliceEvent(calUid, itemUid, null)
        mirrorSavedEvent(calUid, itemUid, null)
      })
    },
    [spliceEvent, isCalLocked, enqueueSave, mirrorSavedEvent],
  )

  // Drag move/resize → patch start+end on the series base.
  // Recurring events never move silently: ask for the scope first (this /
  // this-and-following / all) via the same modal edits and deletes use.
  // Note occurrences share the base raw and event.start of the dragged
  // occurrence (expansion overwrites start/end), so occStart is the
  // occurrence the user actually grabbed.
  const handleMoveResize = useCallback(
    (item: EventItem, start: Date, end: Date) => {
      const calUid = calByItem.get(item.itemUid)
      if (!calUid) return
      if (isCalLocked(calUid)) {
        setNotice('This calendar is locked — event not moved.')
        return
      }
      // Grid positions are display-zone wall time; patches carry true
      // data. Floating events keep their wall time in every zone, so
      // only tz-aware events convert.
      const trueStart = trueTime(item.event.tzid, start)
      const trueEnd = trueTime(item.event.tzid, end)
      if (item.event.recurring && item.event.start) {
        setRecurOp({
          action: 'edit',
          calUid,
          itemUid: item.itemUid,
          baseRaw: item.event.raw,
          occStart: item.event.start,
          allDay: item.event.allDay,
          patch: { start: trueStart, end: trueEnd, allDay: item.event.allDay },
        })
        return
      }
      handleUpdate(calUid, item.itemUid, { start: trueStart, end: trueEnd })
    },
    [calByItem, handleUpdate, isCalLocked, trueTime],
  )

  const addToCal = useCallback((calUid: string, item: EventItem) => {
    setEventsByCal((prev) =>
      new Map(prev).set(calUid, [...(prev.get(calUid) ?? []), item]),
    )
  }, [])

  // Right-click on an event → context menu (Edit / Duplicate to… /
  // Delete). Subscriptions and locked calendars are read-only: only
  // Edit is offered (and even that just shows the read-only popover).
  const openEventMenu = useCallback(
    (item: EventItem, coords: { x: number; y: number }) => {
      const calUid = calByItem.get(item.itemUid)
      if (!calUid) return
      const isSub = subscriptions.some((s) => s.id === calUid)
      const locked = isCalLocked(calUid)
      setPopover(null)
      setEvtMenu({
        x: coords.x,
        y: coords.y,
        item,
        calUid,
        items: [
          {
            label: 'Edit',
            // Writable events go straight to the composer; read-only ones
            // (locked calendar or ICS subscription) open the detail popover,
            // which explains why they can't be edited.
            onSelect: () =>
              isSub || locked
                ? openEvent(item, coords)
                : startEdit(item, calUid),
          },
          {
            label: 'Duplicate to…',
            disabled: isSub || locked,
            onSelect: () =>
              setDupPick({ item, calUid, x: coords.x, y: coords.y }),
          },
          {
            label: 'Delete',
            danger: true,
            disabled: isSub || locked,
            onSelect: () => {
              if (item.event.recurring && item.event.start) {
                setRecurOp({
                  action: 'delete',
                  calUid,
                  itemUid: item.itemUid,
                  baseRaw: item.event.raw,
                  occStart: item.event.start,
                  allDay: item.event.allDay,
                })
              } else {
                void handleDelete(calUid, item.itemUid)
              }
            },
          },
        ],
      })
    },
    [
      calByItem,
      subscriptions,
      isCalLocked,
      openEvent,
      startEdit,
      handleDelete,
    ],
  )

  // Duplicate the picked event onto the chosen calendar and splice the
  // returned item into the destination's optimistic list (same shape
  // as handleCreate). The picker only offers writable calendars, so no
  // locked check here.
  const runDuplicate = useCallback(
    async (destUid: string) => {
      const src = dupPick
      if (!src) return
      setDupBusy(true)
      try {
        const copy = await duplicateEvent(src.calUid, src.item.itemUid, destUid)
        addToCal(destUid, copy)
        setDupPick(null)
      } catch (e) {
        setNotice(e instanceof Error ? e.message : String(e))
      } finally {
        setDupBusy(false)
      }
    },
    [dupPick, addToCal],
  )

  // Apply a recurring edit/delete at the chosen scope.
  const runRecurScope = useCallback(
    async (scope: RecurScope) => {
      const op = recurOp
      if (!op) return
      // The grabbed occurrence's start comes from a render item
      // (display-zone wall); the surgery below works on true data.
      // Floating events keep their wall time in every zone, so only
      // tz-aware series convert.
      const occTzid = parseVEvent(op.baseRaw)?.tzid
      const occStart = occTzid
        ? instantOfRender(op.occStart, dispTz)
        : op.occStart
      if (isCalLocked(op.calUid)) {
        setRecurOp(null)
        setNotice('This calendar is locked.')
        return
      }
      setCreating(true)
      setCreateErr(null)
      try {
        if (op.action === 'delete') {
          if (scope === 'all') {
            await deleteEvent(op.calUid, op.itemUid)
            spliceEvent(op.calUid, op.itemUid, null)
          } else {
            const raw =
              scope === 'this'
                ? addExdate(op.baseRaw, occStart, op.allDay)
                : truncateUntil(op.baseRaw, occStart, op.allDay)
            const updated = await replaceEventRaw(
              op.calUid,
              op.itemUid,
              raw,
            )
            spliceEvent(op.calUid, op.itemUid, updated)
          }
        } else {
          const { patch } = op
          if (scope === 'all') {
            // Shift the whole series by the time delta the user applied
            // to this occurrence; non-time fields set directly. A
            // duration change (drag-resize) applies to every occurrence:
            // the base start keeps its offset from the grabbed
            // occurrence, the end is moved by the same delta as the
            // start plus the duration delta.
            const base = parseVEvent(op.baseRaw)
            const bStart = base?.start ?? patch.start ?? occStart
            const bEnd = base?.end ?? patch.end ?? new Date(occStart.getTime())
            const startDelta =
              (patch.start?.getTime() ?? occStart.getTime()) -
              occStart.getTime()
            const durDelta =
              patch.end && patch.start
                ? patch.end.getTime() -
                  patch.start.getTime() -
                  (bEnd.getTime() - bStart.getTime())
                : 0
            const updated = await updateEvent(op.calUid, op.itemUid, {
              summary: patch.summary,
              location: patch.location,
              description: patch.description,
              allDay: patch.allDay,
              alarms: patch.alarms,
              start: new Date(bStart.getTime() + startDelta),
              end: new Date(bStart.getTime() + startDelta + durDelta),
            })
            spliceEvent(op.calUid, op.itemUid, updated)
          } else if (scope === 'this') {
            const updatedBase = await replaceEventRaw(
              op.calUid,
              op.itemUid,
              addExdate(op.baseRaw, occStart, op.allDay),
            )
            spliceEvent(op.calUid, op.itemUid, updatedBase)
            addToCal(
              op.calUid,
              await createEventRaw(
                op.calUid,
                detachedEvent(op.baseRaw, patch),
              ),
            )
          } else {
            const updatedBase = await replaceEventRaw(
              op.calUid,
              op.itemUid,
              truncateUntil(op.baseRaw, occStart, op.allDay),
            )
            spliceEvent(op.calUid, op.itemUid, updatedBase)
            addToCal(
              op.calUid,
              await createEventRaw(
                op.calUid,
                newSeriesFrom(op.baseRaw, patch),
              ),
            )
          }
        }
        setCreating(false)
        setRecurOp(null)
      } catch (e) {
        setCreating(false)
        setRecurOp(null)
        if (e instanceof EventConflictError) {
          setConflict({
            calUid: op.calUid,
            itemUid: op.itemUid,
            localRaw: e.localRaw,
            serverRaw: e.serverRaw,
          })
          return
        }
        setCreateErr(e instanceof Error ? e.message : String(e))
      }
    },
    [recurOp, spliceEvent, addToCal, isCalLocked, dispTz],
  )

  const resolveConflict = useCallback(
    async (keep: 'local' | 'cloud') => {
      if (!conflict) return
      const { calUid, itemUid, localRaw, serverRaw } = conflict
      setConflictBusy(true)
      try {
        if (keep === 'local') {
          const forced = await forceUpdateEvent(calUid, itemUid, localRaw)
          spliceEvent(calUid, itemUid, forced)
        } else {
          const event = parseVEvent(serverRaw)
          if (event) spliceEvent(calUid, itemUid, { itemUid, event })
        }
        setConflictBusy(false)
        setConflict(null)
      } catch (e) {
        setConflictBusy(false)
        setCreateErr(e instanceof Error ? e.message : String(e))
        setConflict(null)
      }
    },
    [conflict, spliceEvent],
  )

  if (calendars && calendars.length === 0) {
    return (
      <div className="flex h-full min-h-0 flex-1 items-center justify-center bg-bg">
        <p className="text-sm text-text-faint">
          No calendars found in this account.
        </p>
      </div>
    )
  }

  const handleIcsDragOver = (e: React.DragEvent) => {
    if (!e.dataTransfer.types.includes('Files')) return
    e.preventDefault()
    e.dataTransfer.dropEffect = 'copy'
    if (!icsDragHover) setIcsDragHover(true)
  }

  const handleIcsDragLeave = (e: React.DragEvent) => {
    if (e.currentTarget === e.target) setIcsDragHover(false)
  }

  const handleIcsDrop = async (e: React.DragEvent) => {
    setIcsDragHover(false)
    const file = [...e.dataTransfer.files].find(isIcsFile)
    if (!file) return
    e.preventDefault()
    try {
      const text = await file.text()
      const candidates = parseIcsCandidates(text)
      if (candidates.length === 0) {
        setNotice('No events found in that file')
        return
      }
      setImporting(candidates)
    } catch (err) {
      setNotice(
        `Couldn't read .ics: ${err instanceof Error ? err.message : String(err)}`,
      )
    }
  }

  const saveFailedCount = saveJobs.filter((j) => j.status === 'error').length
  const saveSavingCount = saveJobs.length - saveFailedCount
  const showSaveQueueList = saveQueueExpanded || saveFailedCount > 0
  const saveQueueSummary =
    saveFailedCount > 0
      ? `${saveFailedCount} failed${saveSavingCount > 0 ? ` · ${saveSavingCount} saving` : ''}`
      : `Saving ${saveJobs.length} change${saveJobs.length === 1 ? '' : 's'}`

  // Title segments: day-range / month / year, each independently clickable.
  const calTitle = titleSegments(view, anchor)
  const jumpToDay = (d: Date) => {
    const nd = startOfDay(d)
    setAnchor(nd)
    setSelected(nd)
  }
  const jumpToMonth = (y: number, mo: number) => {
    const nd = new Date(
      y,
      mo,
      Math.min(anchor.getDate(), daysInMonth(y, mo)),
    )
    setAnchor(nd)
    setSelected(nd)
  }
  const jumpToYear = (y: number) => {
    const nd = new Date(
      y,
      anchor.getMonth(),
      Math.min(anchor.getDate(), daysInMonth(y, anchor.getMonth())),
    )
    setAnchor(nd)
    setSelected(nd)
  }
  const toggleTitlePopover = (which: 'day' | 'month' | 'year') =>
    setTitlePopover((cur) => (cur === which ? null : which))

  return (
    <div
      className="relative flex h-full min-h-0 flex-1 bg-bg text-text"
      onDragOver={handleIcsDragOver}
      onDragLeave={handleIcsDragLeave}
      onDrop={handleIcsDrop}
    >
      {icsDragHover && (
        <div
          aria-hidden
          className="pointer-events-none absolute inset-0 z-30 flex items-center justify-center border-2 border-dashed border-accent bg-accent-soft/40 text-sm font-medium text-accent"
        >
          Drop .ics to import
        </div>
      )}
      <CalendarSidebar
        key={`${anchor.getFullYear()}-${anchor.getMonth()}`}
        anchor={anchor}
        today={today}
        rangeStart={rangeStart}
        rangeEnd={rangeEnd}
        calendars={sortedCalendars}
        hidden={hidden}
        locked={lockedCals}
        onToggle={toggleCal}
        onToggleLock={toggleLock}
        onPickDay={(d) => {
          const nd = startOfDay(d)
          setAnchor(nd)
          setSelected(nd)
        }}
        onExportCalendar={handleExportCalendar}
        onImportCalendar={handleImportCalendar}
        onRenameCalendar={handleRenameCalendar}
        onSetCalendarColor={handleSetCalendarColor}
        onDeleteCalendar={handleDeleteCalendar}
        onSyncCalendar={handleSyncCalendar}
        onSyncAllCalendars={handleSyncAllCalendars}
        lastSyncedAt={lastCalSync}
        anySyncing={syncingUids.size > 0 || loadingCount > 0}
        onCreateCalendar={handleCreateCalendar}
        onShowAllCalendars={showAllCalendars}
        onHideAllCalendars={hideAllCalendars}
        showDeleted={showDeletedCals}
        onToggleShowDeleted={toggleShowDeletedCals}
        syncingUids={syncingUids}
        showWeekNum={showWeekNum}
        defaultCalUid={defaultCalUid}
        onSetDefaultCal={chooseDefaultCal}
        subscriptions={subscriptions}
        hiddenSubs={hiddenSubs}
        syncingSubIds={syncingSubIds}
        onToggleSub={toggleSub}
        onAddSubscription={handleAddSubscription}
        onRenameSubscription={handleRenameSubscription}
        onRemoveSubscription={handleRemoveSubscription}
        onSyncSubscription={fetchSubscription}
        onUpdateSubscription={updateSubscription}
        width={calSidebarWidth}
        zoom={calSidebarZoom * interfaceScale}
        onResizeStart={handleCalSidebarResizeStart}
        isResizing={isResizingCalSidebar}
      />

      <div
        className="flex min-w-0 flex-1 flex-col"
        style={{ zoom: calMainZoom * interfaceScale }}
      >
        {/* Toolbar */}
        <div className="flex flex-wrap items-center gap-2 border-b border-border px-4 py-2.5">
          <div className="flex flex-wrap items-center gap-1">
            <button
              onClick={() => step(-1)}
              className="flex min-h-9 min-w-9 items-center justify-center rounded-md border border-border text-text-muted transition-colors hover:border-border-strong hover:text-text disabled:cursor-not-allowed disabled:opacity-40"
              aria-label="Previous"
            >
              <AppIcon name="chevronLeft" className="h-4.5 w-4.5" />
            </button>
            <button
              onClick={() => step(1)}
              className="flex min-h-9 min-w-9 items-center justify-center rounded-md border border-border text-text-muted transition-colors hover:border-border-strong hover:text-text disabled:cursor-not-allowed disabled:opacity-40"
              aria-label="Next"
            >
              <AppIcon name="chevronRight" className="h-4.5 w-4.5" />
            </button>
            <button
              onClick={goToday}
              className="ml-1 flex min-h-9 items-center gap-1.5 rounded-md border border-border px-2.5 text-sm text-text-muted transition-colors hover:border-border-strong hover:text-text"
            >
              <AppIcon name="calendar" className="h-4.5 w-4.5" />
              <span>Today</span>
            </button>
            <button
              onClick={() => setComposer({ mode: 'new', date: anchor })}
              className="ml-1 flex min-h-9 items-center gap-1.5 rounded-md bg-accent px-2.5 text-sm font-medium text-bg transition-opacity hover:opacity-90"
            >
              <AppIcon name="plus" className="h-4.5 w-4.5" />
              <span>New</span>
            </button>
            <button
              onClick={() => setPastingIcs(true)}
              title="Paste an .ics / VCALENDAR block to import (Ctrl+V into the dialog)"
              className="ml-1 flex min-h-9 items-center gap-1.5 rounded-md border border-border px-2.5 text-sm text-text-muted transition-colors hover:border-border-strong hover:text-text"
            >
              <AppIcon name="paste" className="h-4.5 w-4.5" />
              <span>Paste invite</span>
            </button>
            <DateField
              value={`${anchor.getFullYear()}-${String(
                anchor.getMonth() + 1,
              ).padStart(2, '0')}-${String(anchor.getDate()).padStart(
                2,
                '0',
              )}`}
              onChange={(iso) => {
                const [y, mo, d] = iso.split('-').map(Number)
                if (!y || !mo || !d) return
                const nd = startOfDay(new Date(y, mo - 1, d))
                setAnchor(nd)
                setSelected(nd)
              }}
              ariaLabel="Go to date"
              className="min-h-9 rounded-md border border-border bg-surface px-2 text-sm text-text-muted"
              buttonClassName="h-9 w-9"
              containerClassName="ml-1 w-40 flex-none"
            />
          </div>
          <div className="flex min-w-0 items-center gap-0.5">
            {calTitle.days && (
              <div className="relative min-w-0">
                <button
                  type="button"
                  data-cal-title-toggle
                  onClick={() => toggleTitlePopover('day')}
                  aria-expanded={titlePopover === 'day'}
                  aria-label="Pick day"
                  title="Pick day"
                  className="flex min-h-9 items-center truncate rounded px-1.5 text-sm font-semibold text-text transition-colors hover:bg-surface-2"
                >
                  {calTitle.days}
                </button>
                {titlePopover === 'day' && (
                  <DayPickerPopover
                    anchor={anchor}
                    selected={selected}
                    today={today}
                    showWeekNum={showWeekNum}
                    onPick={jumpToDay}
                    onClose={() => setTitlePopover(null)}
                  />
                )}
              </div>
            )}
            {calTitle.month && (
              <div className="relative min-w-0">
                <button
                  type="button"
                  data-cal-title-toggle
                  onClick={() => toggleTitlePopover('month')}
                  aria-expanded={titlePopover === 'month'}
                  aria-label="Pick month"
                  title="Pick month"
                  className="flex min-h-9 items-center truncate rounded px-1.5 text-sm font-semibold text-text transition-colors hover:bg-surface-2"
                >
                  {calTitle.month}
                </button>
                {titlePopover === 'month' && (
                  <MonthPickerPopover
                    year={anchor.getFullYear()}
                    month={anchor.getMonth()}
                    onPick={jumpToMonth}
                    onClose={() => setTitlePopover(null)}
                  />
                )}
              </div>
            )}
            {calTitle.year && (
              <div className="relative">
                <button
                  type="button"
                  data-cal-title-toggle
                  onClick={() => toggleTitlePopover('year')}
                  aria-expanded={titlePopover === 'year'}
                  aria-label="Pick year"
                  title="Pick year"
                  className="flex min-h-9 items-center truncate rounded px-1.5 text-sm font-semibold text-text transition-colors hover:bg-surface-2"
                >
                  {calTitle.year}
                </button>
                {titlePopover === 'year' && (
                  <YearPickerPopover
                    year={anchor.getFullYear()}
                    onPick={jumpToYear}
                    onClose={() => setTitlePopover(null)}
                  />
                )}
              </div>
            )}
          </div>

          <div className="ml-auto flex items-center gap-0.5 rounded-lg border border-border p-0.5">
            {VIEWS.map((v) => (
              <button
                key={v.id}
                onClick={() => setView(v.id)}
                className={`flex min-h-8 items-center justify-center rounded-md px-2.5 text-sm transition-colors ${
                  view === v.id
                    ? 'bg-accent-soft text-accent shadow-sm'
                    : 'text-text-muted hover:bg-surface-2'
                }`}
              >
                {v.label}
              </button>
            ))}
          </div>

          {loadingCount > 0 && (
            <span className="text-xs text-text-faint">syncing…</span>
          )}

          {/* Quick collapse/expand of the bed-time (night) hours, only in
              the time-grid views where it applies. Mirrors the settings
              toggle so the user doesn't have to dig into the popover. */}
          {(view === 'day' || view === '3day' || view === 'week') && (
            <button
              type="button"
              onClick={toggleDayWindow}
              aria-pressed={dayWindowOn}
              aria-label={
                dayWindowOn ? 'Show full day' : 'Limit visible hours'
              }
              title={
                dayWindowOn
                  ? 'Show full day (00:00–24:00)'
                  : 'Limit visible hours'
              }
              className={`flex h-9 w-9 items-center justify-center rounded-md border transition-colors ${
                dayWindowOn
                  ? 'border-accent/50 bg-accent-soft text-accent'
                  : 'border-border text-text-muted hover:border-border-strong hover:text-text'
              }`}
            >
              <AppIcon
                name={dayWindowOn ? 'moon' : 'sun'}
                className="h-5 w-5"
              />
            </button>
          )}

          {weatherButtonVisible && (
            <button
              type="button"
              onClick={(e) => {
                const rect = e.currentTarget.getBoundingClientRect()
                openWeatherDetail(selected, {
                  x: rect.left + rect.width / 2,
                  y: rect.bottom + 8,
                })
              }}
              aria-label="Weather details"
              title="Weather details"
              className="flex h-9 w-9 items-center justify-center rounded-md border border-border text-text-muted transition-colors hover:border-border-strong hover:text-text"
            >
              <svg
                viewBox="0 0 16 16"
                className="h-5 w-5"
                fill="none"
                stroke="currentColor"
                strokeWidth="1.5"
                strokeLinecap="round"
                strokeLinejoin="round"
                aria-hidden
              >
                <circle cx="8" cy="8" r="3" />
                <path d="M8 1v1.5M8 13.5V15M1 8h1.5M13.5 8H15M3.05 3.05l1.06 1.06M11.89 11.89l1.06 1.06M3.05 12.95l1.06-1.06M11.89 4.11l1.06-1.06" />
              </svg>
            </button>
          )}

          <div className="relative">
            <button
              type="button"
              onClick={() => setSettingsOpen((o) => !o)}
              aria-expanded={settingsOpen}
              aria-label="Calendar settings"
              title="Calendar settings (zoom, week numbers, overlay)"
              className="flex h-9 w-9 items-center justify-center rounded-md border border-border text-text-muted transition-colors hover:border-border-strong hover:text-text"
            >
              <AppIcon name="sliders" className="h-5 w-5" />
            </button>
            {settingsOpen && (
              <CalendarSettingsPopover
                showWeekNum={showWeekNum}
                onToggleWeekNum={toggleShowWeekNum}
                showTasks={showTasks}
                onToggleShowTasks={toggleShowTasks}
                showBirthdays={showBirthdays}
                onToggleShowBirthdays={toggleShowBirthdays}
                bdayCategories={bdayCategories}
                hiddenBdayCategories={hiddenBdayCategories}
                onToggleBdayCategory={toggleBdayCategory}
                weatherLocation={weatherLocation}
                onSetWeatherLocation={setWeatherLocation}
                weatherUnits={weatherUnits}
                onSetWeatherUnits={setWeatherUnits}
                weatherRefreshMin={weatherRefreshMin}
                onSetWeatherRefreshMin={setWeatherRefreshMin}
                weatherPastDays={weatherPastDays}
                onSetWeatherPastDays={setWeatherPastDays}
                weatherProvider={weatherProvider}
                onSetWeatherProvider={setWeatherProvider}
                weatherCustomUrl={weatherCustomUrl}
                onSetWeatherCustomUrl={setWeatherCustomUrl}
                weatherExternalPanel={weatherExternalPanel}
                onSetWeatherExternalPanel={setWeatherExternalPanel}
                weatherYrPlace={weatherYrPlace}
                onSetWeatherYrPlace={setWeatherYrPlace}
                weatherCustomEmbedUrl={weatherCustomEmbedUrl}
                onSetWeatherCustomEmbedUrl={setWeatherCustomEmbedUrl}
                weatherBackground={weatherBackground}
                onSetWeatherBackground={setWeatherBackground}
                weatherToolbarIcon={weatherToolbarIcon}
                onSetWeatherToolbarIcon={setWeatherToolbarIcon}
                weatherArchive={weatherArchive}
                onSetWeatherArchive={setWeatherArchive}
                weatherSyncing={weatherSyncing}
                weatherFetchedAt={weatherLocation ? weatherFetchedAt : null}
                weatherError={weatherLocation ? weatherError : null}
                onRefreshWeather={() => void refreshWeather()}
                mainZoomPct={Math.round(calMainZoom * 100)}
                onMainZoom={adjustCalMainZoom}
                sidebarZoomPct={Math.round(calSidebarZoom * 100)}
                onSidebarZoom={adjustCalSidebarZoom}
                hourPx={calHourPx}
                onHourPx={adjustCalHourPx}
                sortBy={calSort}
                onSortBy={setCalSort}
                sortReverse={calSortReverse}
                onToggleSortReverse={toggleCalSortReverse}
                dayWindowOn={dayWindowOn}
                onToggleDayWindow={toggleDayWindow}
                dayWindow={dayWindow}
                onSetDayWindow={setDayWindow}
                weekendWindowOn={weekendWindowOn}
                onToggleWeekendWindow={toggleWeekendWindow}
                weekendWindow={weekendWindow}
                onSetWeekendWindow={setWeekendWindow}
                onLogout={handleLogout}
                onClose={() => setSettingsOpen(false)}
              />
            )}
          </div>
        </div>

        {/* Active view */}
        {view === 'year' ? (
          <YearGrid
            year={anchor.getFullYear()}
            byDay={byDay}
            birthdaysByDay={birthdaysByDay}
            today={today}
            selected={selected}
            onPickDay={pickDay}
            onPickMonth={pickMonth}
          />
        ) : view === 'month' ? (
          <MonthGrid
            days={monthDays}
            monthOf={anchor.getMonth()}
            byDay={byDay}
            colorFor={colorFor}
            today={today}
            selected={selected}
            onPickDay={pickDay}
            onNewEvent={(d) => setComposer({ mode: 'new', date: d })}
            onOpenEvent={openEvent}
            onContextMenuEvent={openEventMenu}
            onShowMore={(d, coords) =>
              setDayPopover({ day: d, x: coords.x, y: coords.y })
            }
            tasksByDay={tasksByDay}
            onToggleTask={toggleTask}
            birthdaysByDay={birthdaysByDay}
            onOpenBirthday={openBirthday}
            weatherByDay={weatherByDay}
            weatherUnits={weatherUnits}
            showWeekNum={showWeekNum}
            weatherBackground={weatherBackground}
            onOpenWeather={onOpenWeather}
          />
        ) : (
          <TimeGrid
            tz={dispTz}
            days={dayRange}
            byDay={byDay}
            colorFor={colorFor}
            showWeekNum={showWeekNum}
            hourPx={calHourPx}
            visibleStartH={visibleStartH}
            visibleEndH={visibleEndH}
            extendH={extendH}
            nightByDay={nightByDay}
            onToggleNight={toggleDayWindow}
            nightActive={dayWindowOn}
            today={today}
            selected={selected}
            onPickDay={pickDay}
            onNewEvent={(d, hour) =>
              setComposer({ mode: 'new', date: d, hour })
            }
            onNewAllDay={(d) =>
              setComposer({ mode: 'new', date: d, allDay: true })
            }
            onOpenEvent={openEvent}
            onContextMenuEvent={openEventMenu}
            onCreateRange={(start, end) =>
              setComposer({ mode: 'new', date: start, start, end })
            }
            onMoveResize={handleMoveResize}
            tasksByDay={tasksByDay}
            onToggleTask={toggleTask}
            birthdaysByDay={birthdaysByDay}
            onOpenBirthday={openBirthday}
            weatherByHour={weatherByHour}
            weatherUnits={weatherUnits}
            weatherBackground={weatherBackground}
            onOpenWeather={onOpenWeatherAtTime}
            onWeatherContextMenu={onWeatherContextMenu}
          />
        )}
      </div>

      {pastingIcs && (
        <PasteIcsModal
          onCancel={() => setPastingIcs(false)}
          onParsed={(candidates) => {
            setPastingIcs(false)
            setImporting(candidates)
          }}
        />
      )}
      {importing && calendars && calendars.length > 0 && (
        <ImportIcsModal
          candidates={importing}
          calendars={calendars}
          eventsByCal={eventsByCal}
          defaultCalendarUid={
            // Default to the first non-hidden calendar so the user can
            // just hit Enter to import into "their" calendar.
            calendars.find((c) => !hidden.has(c.uid) && !c.isDeleted)?.uid
          }
          onCancel={() => setImporting(null)}
          onConfirm={handleImportCandidates}
        />
      )}
      {composer && writableCalendars.length > 0 && (
        <EventComposer
          date={
            composer.mode === 'new'
              ? composer.date
              : (composer.item.event.start ?? new Date())
          }
          defaultHour={composer.mode === 'new' ? composer.hour : undefined}
          initialStart={composer.mode === 'new' ? composer.start : undefined}
          initialEnd={composer.mode === 'new' ? composer.end : undefined}
          initialAllDay={composer.mode === 'new' ? composer.allDay : undefined}
          editing={composer.mode === 'edit' ? composer.item : undefined}
          calendars={writableCalendars}
          defaultCalUid={
            composer.mode === 'edit' ? composer.calUid : defaultCalUid
          }
          displayTz={dispTz}
          saving={creating}
          error={createErr}
          onCreate={handleCreate}
          onUpdate={
            composer.mode === 'edit'
              ? (patch, newCalUid) => {
                  const it =
                    composer.mode === 'edit' ? composer.item : null
                  if (it?.event.recurring && it.event.start) {
                    editBaseRef.current = null
                    setServerChanged(false)
                    setComposer(null)
                    setRecurOp({
                      action: 'edit',
                      calUid: composer.calUid,
                      itemUid: it.itemUid,
                      baseRaw: it.event.raw,
                      occStart: it.event.start,
                      allDay: patch.allDay ?? it.event.allDay,
                      patch,
                    })
                  } else {
                    handleEditSave(
                      composer.calUid,
                      composer.item.itemUid,
                      patch,
                      newCalUid,
                    )
                  }
                }
              : undefined
          }
          onDelete={
            composer.mode === 'edit'
              ? () => {
                  const it =
                    composer.mode === 'edit' ? composer.item : null
                  if (it?.event.recurring && it.event.start) {
                    setComposer(null)
                    setRecurOp({
                      action: 'delete',
                      calUid: composer.calUid,
                      itemUid: it.itemUid,
                      baseRaw: it.event.raw,
                      occStart: it.event.start,
                      allDay: it.event.allDay,
                    })
                  } else {
                    handleDelete(composer.calUid, composer.item.itemUid)
                  }
                }
              : undefined
          }
          serverChanged={composer.mode === 'edit' && serverChanged}
          onReload={composer.mode === 'edit' ? reloadEditing : undefined}
          onClose={closeComposer}
        />
      )}

      {conflict && (
        <ConflictModal
          localRaw={conflict.localRaw}
          serverRaw={conflict.serverRaw}
          busy={conflictBusy}
          onKeepLocal={() => resolveConflict('local')}
          onKeepCloud={() => resolveConflict('cloud')}
          onClose={() => setConflict(null)}
        />
      )}

      {recurOp && (
        <RecurrenceScopeModal
          action={recurOp.action}
          busy={creating}
          onPick={runRecurScope}
          onClose={() => setRecurOp(null)}
        />
      )}

      {deletingCal && (
        <ConfirmModal
          title={`Delete calendar "${deletingCal.name || '(untitled)'}"?`}
          body="It becomes a tombstone you can still see via “Show deleted”. Other EteSync clients will remove it on their next sync."
          confirmLabel="Delete"
          destructive
          onConfirm={confirmDeleteCalendar}
          onCancel={() => setDeletingCal(null)}
        />
      )}

      {popover && (
        <EventPopover
          item={popover.item}
          calName={
            calendars?.find((c) => c.uid === popover.calUid)?.name ??
            subscriptions.find((s) => s.id === popover.calUid)?.name
          }
          x={popover.x}
          y={popover.y}
          busy={creating}
          readOnly={popover.readOnly}
          readOnlyReason={popover.readOnlyReason}
          onEdit={editFromPopover}
          onDelete={() => {
            const it = popover.item
            if (it.event.recurring && it.event.start) {
              setRecurOp({
                action: 'delete',
                calUid: popover.calUid,
                itemUid: it.itemUid,
                baseRaw: it.event.raw,
                occStart: it.event.start,
                allDay: it.event.allDay,
              })
            } else {
              handleDelete(popover.calUid, it.itemUid)
            }
            setPopover(null)
          }}
          onClose={() => setPopover(null)}
        />
      )}

      {evtMenu && (
        <ContextMenu
          menu={evtMenu}
          onClose={() => setEvtMenu(null)}
        />
      )}

      {weatherMenu && (
        <ContextMenu
          menu={weatherMenu}
          onClose={() => setWeatherMenu(null)}
        />
      )}

      {dupPick && (
        <DuplicatePickerPopover
          calendars={writableCalendars}
          x={dupPick.x}
          y={dupPick.y}
          busy={dupBusy}
          onPick={runDuplicate}
          onClose={() => setDupPick(null)}
        />
      )}

      {dayPopover && (
        <DayPopover
          day={dayPopover.day}
          events={byDay.get(dayKey(dayPopover.day)) ?? []}
          tasks={tasksByDay.get(dayKey(dayPopover.day)) ?? []}
          birthdays={birthdaysByDay.get(dayKey(dayPopover.day)) ?? []}
          colorFor={colorFor}
          x={dayPopover.x}
          y={dayPopover.y}
          onOpenEvent={(item, coords) => {
            setDayPopover(null)
            openEvent(item, coords)
          }}
          onToggleTask={toggleTask}
          onOpenBirthday={(b) => {
            setDayPopover(null)
            openBirthday(b)
          }}
          onClose={() => setDayPopover(null)}
        />
      )}

      {weatherDetail && (
        <WeatherDetailPopover
          // Remount per day/tab so the active tab starts from the
          // requested default (hourly grid vs external panel).
          key={`${dayKey(weatherDetail.day)}-${weatherDetail.tab ?? 'default'}`}
          day={weatherDetail.day}
          daily={weatherByDay.get(dayKey(weatherDetail.day)) ?? null}
          hourly={allHourly}
          units={weatherUnits}
          location={weatherLocation}
          externalPanel={weatherExternalPanel}
          yrPlace={weatherYrPlace}
          customEmbedUrl={weatherCustomEmbedUrl}
          anchor={weatherDetail.anchor}
          initialTab={weatherDetail.tab}
          onClose={() => setWeatherDetail(null)}
        />
      )}

      {importState && (
        <div
          role="status"
          aria-live="polite"
          className="fixed bottom-3 left-1/2 z-50 w-80 -translate-x-1/2 rounded-lg border border-border bg-surface shadow-xl"
        >
          <div className="px-3 py-2">
            <div className="mb-1.5 flex items-center justify-between gap-2 text-xs text-text">
              <button
                type="button"
                onClick={() =>
                  setImportState((s) =>
                    s ? { ...s, expanded: !s.expanded } : s,
                  )
                }
                aria-expanded={importState.expanded}
                className="flex min-w-0 items-center gap-1.5 text-left hover:text-accent"
                title={importState.expanded ? 'Hide details' : 'Show details'}
              >
                <span aria-hidden className="text-text-faint">
                  <AppIcon
                    name={importState.expanded ? 'chevronDown' : 'chevronRight'}
                    className="h-3.5 w-3.5"
                  />
                </span>
                <span className="truncate">
                  {importState.status === 'running'
                    ? 'Importing…'
                    : importState.status === 'cancelled'
                      ? 'Import cancelled'
                      : 'Import complete'}
                </span>
              </button>
              <span className="shrink-0 tabular-nums text-text-faint">
                {importState.done} / {importState.total}
              </span>
            </div>

            <div className="h-1.5 w-full overflow-hidden rounded-full bg-surface-2">
              <div
                className={`h-full rounded-full transition-all duration-150 ${
                  importState.status === 'cancelled'
                    ? 'bg-text-faint'
                    : 'bg-accent'
                }`}
                style={{
                  width: `${
                    importState.total > 0
                      ? (importState.done / importState.total) * 100
                      : 0
                  }%`,
                }}
              />
            </div>

            <div className="mt-1.5 flex items-center justify-between gap-2">
              <span className="text-[11px] text-text-faint">
                {importState.added > 0 && `${importState.added} added`}
                {importState.updated > 0 &&
                  `${importState.added > 0 ? ' · ' : ''}${importState.updated} updated`}
                {importState.failed > 0 &&
                  `${importState.added > 0 || importState.updated > 0 ? ' · ' : ''}${importState.failed} failed`}
              </span>
              {importState.status === 'running' ? (
                <button
                  type="button"
                  onClick={() => {
                    importCancelRef.current = true
                  }}
                  className="rounded-md border border-border px-2 py-0.5 text-[11px] text-text-muted transition-colors hover:border-danger hover:text-danger"
                >
                  Cancel
                </button>
              ) : (
                <button
                  type="button"
                  onClick={() => setImportState(null)}
                  className="rounded-md border border-border px-2 py-0.5 text-[11px] text-text-muted transition-colors hover:border-border-strong hover:text-text"
                >
                  Close
                </button>
              )}
            </div>
          </div>

          {importState.expanded && (
            <ul className="max-h-56 overflow-y-auto border-t border-border text-[11px]">
              {importState.log.length === 0 ? (
                <li className="px-3 py-2 text-text-faint">No events yet…</li>
              ) : (
                importState.log
                  .slice()
                  .reverse()
                  .map((e, i) => (
                    <li
                      key={i}
                      className="flex items-start gap-2 border-b border-border/50 px-3 py-1.5 last:border-b-0"
                    >
                      <span
                        aria-hidden
                        className={`mt-px shrink-0 ${
                          e.outcome === 'failed'
                            ? 'text-danger'
                            : 'text-accent'
                        }`}
                        title={e.outcome}
                      >
                        {e.outcome === 'failed' ? (
                          <AppIcon name="x" className="h-3.5 w-3.5" />
                        ) : e.outcome === 'updated' ? (
                          <AppIcon name="sync" className="h-3.5 w-3.5" />
                        ) : (
                          <AppIcon name="check" className="h-3.5 w-3.5" />
                        )}
                      </span>
                      <span className="min-w-0 flex-1">
                        <span className="block truncate text-text">
                          {e.summary}
                        </span>
                        <span className="block truncate text-text-faint">
                          {e.when}
                          {e.error ? ` · ${e.error}` : ''}
                        </span>
                      </span>
                    </li>
                  ))
              )}
            </ul>
          )}
        </div>
      )}

      {notice && !importState && (
        <div
          role="status"
          className={`fixed left-1/2 z-50 -translate-x-1/2 rounded-md border border-border bg-surface px-3 py-1.5 text-xs text-text shadow-lg ${saveJobs.length > 0 ? 'bottom-14' : 'bottom-3'}`}
        >
          {notice}
        </div>
      )}

      {/* Background save queue. The event modal closes immediately, so this
          is the only in-flight feedback. A single save shows its own chip;
          several collapse into a summary ("Saving 3 changes") with an
          expand toggle. Failures stay expanded so Retry / Dismiss are
          always reachable. */}
      {saveJobs.length > 0 && (
        <div className="fixed bottom-3 left-1/2 z-50 flex w-max max-w-[calc(100vw-1.5rem)] -translate-x-1/2 flex-col items-stretch gap-1">
          {saveJobs.length > 1 && (
            <div
              role={saveFailedCount > 0 ? 'alert' : 'status'}
              className={
                saveFailedCount > 0
                  ? 'flex items-center gap-2 rounded-md border border-danger/40 bg-danger/10 px-3 py-1.5 text-xs text-danger shadow-lg'
                  : 'flex items-center gap-2 rounded-md border border-border bg-surface px-3 py-1.5 text-xs text-text shadow-lg'
              }
            >
              <span aria-hidden className="shrink-0">
                {saveFailedCount > 0 ? (
                  <AppIcon name="alert" className="h-4 w-4" />
                ) : (
                  <AppIcon name="sync" spin className="h-4 w-4" />
                )}
              </span>
              <span className="min-w-0 flex-1 truncate">
                {saveQueueSummary}
              </span>
              {saveFailedCount === 0 && (
                <button
                  type="button"
                  onClick={() => setSaveQueueExpanded((v) => !v)}
                  aria-expanded={showSaveQueueList}
                  aria-label={
                    showSaveQueueList
                      ? 'Hide queued changes'
                      : 'Show queued changes'
                  }
                  title={
                    showSaveQueueList
                      ? 'Hide queued changes'
                      : 'Show queued changes'
                  }
                  className="flex h-6 w-6 shrink-0 items-center justify-center rounded text-text-muted transition-colors hover:bg-surface-2 hover:text-text"
                >
                  <AppIcon
                    name="chevronDown"
                    className={`h-3.5 w-3.5 transition-transform ${
                      showSaveQueueList ? 'rotate-180' : ''
                    }`}
                  />
                </button>
              )}
            </div>
          )}
          {(saveJobs.length === 1 || showSaveQueueList) && (
            <div className="flex max-h-[40vh] flex-col gap-1 overflow-y-auto">
              {saveJobs.map((job) => (
                <div
                  key={job.id}
                  role={job.status === 'error' ? 'alert' : 'status'}
                  className={
                    job.status === 'error'
                      ? 'flex items-center gap-2 rounded-md border border-danger/40 bg-danger/10 px-3 py-1.5 text-xs text-danger shadow-lg'
                      : 'flex items-center gap-2 rounded-md border border-border bg-surface px-3 py-1.5 text-xs text-text shadow-lg'
                  }
                >
                  <span aria-hidden className="shrink-0">
                    {job.status === 'error' ? (
                      <AppIcon name="alert" className="h-4 w-4" />
                    ) : (
                      <AppIcon name="sync" spin className="h-4 w-4" />
                    )}
                  </span>
                  <span className="min-w-0 flex-1 truncate">
                    {job.status === 'error'
                      ? `${job.label} — ${job.error}`
                      : job.label}
                  </span>
                  {job.status === 'error' && (
                    <>
                      <button
                        type="button"
                        onClick={() => retrySaveJob(job.id)}
                        className="flex shrink-0 items-center gap-1 rounded border border-danger/50 px-1.5 py-0.5 text-[11px] hover:bg-danger/10"
                      >
                        <AppIcon name="sync" className="h-3.5 w-3.5" />
                        Retry
                      </button>
                      <button
                        type="button"
                        onClick={() => dismissSaveJob(job.id)}
                        aria-label="Dismiss"
                        className="flex h-8 w-8 shrink-0 items-center justify-center rounded text-danger/70 hover:text-danger"
                      >
                        <AppIcon name="x" className="h-4 w-4" />
                      </button>
                    </>
                  )}
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {/* Persistent, dismissible sync/network error. Bottom-right so it
          doesn't fight the centered info toast or the import progress bar.
          Stays until the user dismisses it or a sync succeeds — a flaky
          connection shouldn't silently vanish, but it also must never
          blank the calendar. */}
      {syncError && (
        <div
          role="alert"
          className="fixed bottom-3 right-3 z-50 flex max-w-sm items-start gap-2 rounded-md border border-danger/40 bg-danger/10 px-3 py-2 text-xs text-danger shadow-lg"
        >
          <span aria-hidden className="mt-0.5 shrink-0">
            <AppIcon name="alert" className="h-4 w-4" />
          </span>
          <span className="min-w-0 flex-1">{syncError}</span>
          <button
            type="button"
            onClick={() => setSyncError(null)}
            aria-label="Dismiss error"
            className="-mr-1 -mt-1 flex h-8 w-8 shrink-0 items-center justify-center rounded text-danger/70 hover:text-danger"
          >
            <AppIcon name="x" className="h-4 w-4" />
          </button>
        </div>
      )}
    </div>
  )
}
