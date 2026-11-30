// User preferences owned by the Tasks view. Shared between MainView and any
// future GlobalSettings surface. All reads validate against localStorage and
// fall back to defaults; all writes persist first, then broadcast a custom
// event so every mounted useTaskPreferences hook re-reads and stays live.

import { DEFAULT_FILTER, type FilterSpec } from './taskFilter'

export const TASK_PREFERENCES_CHANGED_EVENT =
  'ete-sthetic:task-preferences-changed'

const HIDE_COMPLETED_KEY = 'ete-sthetic.hideCompleted'
const SHOW_DELETED_LISTS_KEY = 'ete-sthetic.showDeletedLists'
const SIDEBAR_SORT_KEY = 'ete-sthetic.sidebarSort'
const PHONE_PRIORITY_KEY = 'ete-sthetic.phoneFriendlyPriority'

// Adaptive sync settings (all in minutes; 0 = off/manual). The active
// list refreshes frequently; other lists much less often; switching to
// a list kicks a background sync only if it's older than the freshness
// window.
const ACTIVE_SYNC_KEY = 'ete-sthetic.activeSyncMin'
const BG_SYNC_KEY = 'ete-sthetic.bgSyncMin'
const SWITCH_FRESH_KEY = 'ete-sthetic.switchFreshMin'

export const ACTIVE_SYNC_OPTIONS = [0, 1, 5, 15, 30, 60] as const
export const BG_SYNC_OPTIONS = [0, 30, 60, 240, 720, 1440] as const
export const SWITCH_FRESH_OPTIONS = [0, 15, 30, 60, 240] as const

export const DEFAULT_ACTIVE_SYNC_MIN = 15
export const DEFAULT_BG_SYNC_MIN = 240
export const DEFAULT_SWITCH_FRESH_MIN = 30

export type SidebarSort = 'name' | 'open' | 'total'

export interface SidebarSortSpec {
  sort: SidebarSort
  reverse: boolean
}

export const DEFAULT_SIDEBAR_SORT: SidebarSortSpec = {
  sort: 'name',
  reverse: false,
}

export type ZoomZone = 'sidebar' | 'tasks' | 'details'

const ZOOM_MIN = 0.6
const ZOOM_MAX = 2
const ZOOM_KEY: Record<ZoomZone, string> = {
  sidebar: 'ete-sthetic.zoom.sidebar',
  tasks: 'ete-sthetic.zoom.tasks',
  details: 'ete-sthetic.zoom.details',
}

export const ZOOM_STEP = 0.1

export function clampZoom(n: number): number {
  if (!Number.isFinite(n)) return 1
  return Math.max(ZOOM_MIN, Math.min(ZOOM_MAX, Math.round(n * 100) / 100))
}

export function readIntPref(
  key: string,
  options: readonly number[],
  fallback: number,
): number {
  try {
    const raw = localStorage.getItem(key)
    // Missing key => fallback. `Number(null)` is 0, which is itself a
    // valid "manual only" option, so an unset pref would otherwise read
    // as off instead of the intended default cadence.
    if (raw === null) return fallback
    const v = Number(raw)
    return options.includes(v) ? v : fallback
  } catch {
    return fallback
  }
}

export function writeIntPref(key: string, n: number) {
  try {
    localStorage.setItem(key, String(n))
  } catch {
    // not fatal
  }
}

export function writeActiveSyncMin(n: number) {
  writeIntPref(ACTIVE_SYNC_KEY, n)
}

export function writeBgSyncMin(n: number) {
  writeIntPref(BG_SYNC_KEY, n)
}

export function writeSwitchFreshMin(n: number) {
  writeIntPref(SWITCH_FRESH_KEY, n)
}

export function dispatchTaskPreferencesChanged() {
  try {
    window.dispatchEvent(new CustomEvent(TASK_PREFERENCES_CHANGED_EVENT))
  } catch {
    // not fatal
  }
}

export function readHideCompleted(): boolean {
  try {
    return localStorage.getItem(HIDE_COMPLETED_KEY) === 'true'
  } catch {
    return false
  }
}

export function writeHideCompleted(value: boolean) {
  try {
    localStorage.setItem(HIDE_COMPLETED_KEY, value ? 'true' : 'false')
  } catch {
    // localStorage unavailable; not fatal.
  }
}

export function readShowDeletedLists(): boolean {
  try {
    return localStorage.getItem(SHOW_DELETED_LISTS_KEY) === 'true'
  } catch {
    return false
  }
}

export function writeShowDeletedLists(value: boolean) {
  try {
    localStorage.setItem(SHOW_DELETED_LISTS_KEY, value ? 'true' : 'false')
  } catch {
    // not fatal
  }
}

export function readSidebarSort(): SidebarSortSpec {
  try {
    const raw = localStorage.getItem(SIDEBAR_SORT_KEY)
    if (!raw) return DEFAULT_SIDEBAR_SORT
    const parsed = JSON.parse(raw) as Partial<SidebarSortSpec>
    const sort =
      parsed.sort === 'name' ||
      parsed.sort === 'open' ||
      parsed.sort === 'total'
        ? parsed.sort
        : DEFAULT_SIDEBAR_SORT.sort
    return { sort, reverse: parsed.reverse === true }
  } catch {
    return DEFAULT_SIDEBAR_SORT
  }
}

export function writeSidebarSort(v: SidebarSortSpec) {
  try {
    localStorage.setItem(SIDEBAR_SORT_KEY, JSON.stringify(v))
  } catch {
    // not fatal
  }
}

export function readPhonePriority(): boolean {
  try {
    return localStorage.getItem(PHONE_PRIORITY_KEY) === 'true'
  } catch {
    return false
  }
}

export function writePhonePriority(value: boolean) {
  try {
    localStorage.setItem(PHONE_PRIORITY_KEY, value ? 'true' : 'false')
  } catch {
    // not fatal
  }
}

export function readZoom(zone: ZoomZone): number {
  try {
    const raw = localStorage.getItem(ZOOM_KEY[zone])
    if (raw == null) return 1
    return clampZoom(Number(raw))
  } catch {
    return 1
  }
}

export function writeZoom(zone: ZoomZone, value: number) {
  try {
    localStorage.setItem(ZOOM_KEY[zone], String(value))
  } catch {
    // not fatal
  }
}

// Read all preferences at once. Used by the hook to build its initial state
// and to refresh after an external change.
export function readTaskPreferences(): {
  filter: FilterSpec
  showDeletedLists: boolean
  sidebarSort: SidebarSortSpec
  phonePriority: boolean
  zoom: Record<ZoomZone, number>
  activeSyncMin: number
  bgSyncMin: number
  switchFreshMin: number
} {
  return {
    filter: { ...DEFAULT_FILTER, hideCompleted: readHideCompleted() },
    showDeletedLists: readShowDeletedLists(),
    sidebarSort: readSidebarSort(),
    phonePriority: readPhonePriority(),
    zoom: {
      sidebar: readZoom('sidebar'),
      tasks: readZoom('tasks'),
      details: readZoom('details'),
    },
    activeSyncMin: readIntPref(
      ACTIVE_SYNC_KEY,
      ACTIVE_SYNC_OPTIONS,
      DEFAULT_ACTIVE_SYNC_MIN,
    ),
    bgSyncMin: readIntPref(BG_SYNC_KEY, BG_SYNC_OPTIONS, DEFAULT_BG_SYNC_MIN),
    switchFreshMin: readIntPref(
      SWITCH_FRESH_KEY,
      SWITCH_FRESH_OPTIONS,
      DEFAULT_SWITCH_FRESH_MIN,
    ),
  }
}
