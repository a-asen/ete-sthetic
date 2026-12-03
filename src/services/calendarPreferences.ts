import {
  readWeatherLocation,
  writeWeatherLocation,
  readWeatherUnits,
  writeWeatherUnits,
  readWeatherRefresh,
  writeWeatherRefresh,
  readWeatherPastDays,
  writeWeatherPastDays,
  readWeatherProvider,
  writeWeatherProvider,
  readWeatherCustomUrl,
  writeWeatherCustomUrl,
  readWeatherExternalPanel,
  writeWeatherExternalPanel,
  readWeatherYrPlace,
  writeWeatherYrPlace,
  readWeatherCustomEmbedUrl,
  writeWeatherCustomEmbedUrl,
  readWeatherBackground,
  writeWeatherBackground,
  readWeatherToolbarIcon,
  writeWeatherToolbarIcon,
  readWeatherArchive,
  writeWeatherArchive,
  LOCATION_KEY as WEATHER_LOCATION_KEY,
  UNITS_KEY as WEATHER_UNITS_KEY,
  REFRESH_KEY as WEATHER_REFRESH_KEY,
  PAST_DAYS_KEY as WEATHER_PAST_DAYS_KEY,
  PROVIDER_KEY as WEATHER_PROVIDER_KEY,
  CUSTOM_URL_KEY as WEATHER_CUSTOM_URL_KEY,
  EXTERNAL_PANEL_KEY as WEATHER_EXTERNAL_PANEL_KEY,
  YR_PLACE_KEY as WEATHER_YR_PLACE_KEY,
  CUSTOM_EMBED_URL_KEY as WEATHER_CUSTOM_EMBED_URL_KEY,
  BACKGROUND_KEY as WEATHER_BACKGROUND_KEY,
  TOOLBAR_ICON_KEY as WEATHER_TOOLBAR_ICON_KEY,
  ARCHIVE_KEY as WEATHER_ARCHIVE_KEY,
  type WeatherLocation,
  type WeatherUnits,
  type WeatherProvider,
  type WeatherExternalPanel,
} from './weather'
import { writeWeatherCache } from './weather'
import { getCalMemory, patchCalMemory } from './calstore'

// Process-local events that keep multiple useCalendarPreferences()
// instances (and a future GlobalSettings panel) in sync within the same
// window. Cross-tab changes are handled by the storage listener in the
// hook, which re-dispatches locally.
export const CALENDAR_PREFERENCES_CHANGED_EVENT =
  'ete-sthetic:calendar-preferences-changed'

export type CalSort = 'original' | 'name'

export interface DayWindow {
  startH: number
  endH: number
}

const WEEKNUM_KEY = 'cal.weekNumbers'
const SHOW_TASKS_KEY = 'cal.showTasks'
const SHOW_BIRTHDAYS_KEY = 'cal.showBirthdays'
const HIDDEN_BDAY_CATS_KEY = 'cal.hiddenBdayCategories'
const MAIN_ZOOM_KEY = 'cal.mainZoom'
const SIDEBAR_ZOOM_KEY = 'cal.sidebarZoom'
const HOUR_PX_KEY = 'cal.hourPx'
const CAL_SORT_KEY = 'cal.sort'
const CAL_SORT_REV_KEY = 'cal.sortReverse'
const DAY_WINDOW_ON_KEY = 'cal.dayWindowOn'
const DAY_WINDOW_KEY = 'cal.dayWindow'
const WEEKEND_WINDOW_ON_KEY = 'cal.weekendWindowOn'
const WEEKEND_WINDOW_KEY = 'cal.weekendWindow'

const ALL_KEYS = new Set([
  WEEKNUM_KEY,
  SHOW_TASKS_KEY,
  SHOW_BIRTHDAYS_KEY,
  HIDDEN_BDAY_CATS_KEY,
  MAIN_ZOOM_KEY,
  SIDEBAR_ZOOM_KEY,
  HOUR_PX_KEY,
  CAL_SORT_KEY,
  CAL_SORT_REV_KEY,
  DAY_WINDOW_ON_KEY,
  DAY_WINDOW_KEY,
  WEEKEND_WINDOW_ON_KEY,
  WEEKEND_WINDOW_KEY,
  WEATHER_LOCATION_KEY,
  WEATHER_UNITS_KEY,
  WEATHER_REFRESH_KEY,
  WEATHER_PAST_DAYS_KEY,
  WEATHER_PROVIDER_KEY,
  WEATHER_CUSTOM_URL_KEY,
  WEATHER_EXTERNAL_PANEL_KEY,
  WEATHER_YR_PLACE_KEY,
  WEATHER_CUSTOM_EMBED_URL_KEY,
  WEATHER_BACKGROUND_KEY,
  WEATHER_TOOLBAR_ICON_KEY,
  WEATHER_ARCHIVE_KEY,
])

// 30 = 06:00 the next morning — the furthest the day-end may extend.
export const MAX_END_H = 30
export const DAY_WINDOW_DEFAULT: DayWindow = { startH: 0, endH: 24 }
export const WEEKEND_WINDOW_DEFAULT: DayWindow = { startH: 0, endH: 27 }

export const HOUR_PX_MIN = 28
export const HOUR_PX_MAX = 96
export const HOUR_PX_DEFAULT = 44
export const ZOOM_MIN = 0.7
export const ZOOM_MAX = 1.6
export const ZOOM_DEFAULT = 1

function readBool(key: string, fallback: boolean): boolean {
  try {
    const raw = localStorage.getItem(key)
    if (raw === null) return fallback
    return raw === '1'
  } catch {
    return fallback
  }
}

function writeBool(key: string, v: boolean): void {
  try {
    localStorage.setItem(key, v ? '1' : '0')
  } catch {
    // Private mode / storage disabled — pref just won't persist.
  }
}

function readStr(key: string, fallback: string): string {
  try {
    return localStorage.getItem(key) ?? fallback
  } catch {
    return fallback
  }
}

function writeStr(key: string, v: string): void {
  try {
    localStorage.setItem(key, v)
  } catch {
    // not fatal
  }
}

function readNum(
  key: string,
  fallback: number,
  min: number,
  max: number,
): number {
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

function readWindow(key: string, fallback: DayWindow): DayWindow {
  try {
    const raw = localStorage.getItem(key)
    if (!raw) return fallback
    const parsed = JSON.parse(raw) as Partial<DayWindow>
    const startH = Math.max(0, Math.min(23, Number(parsed.startH ?? 0)))
    const endH = Math.max(
      startH + 1,
      Math.min(MAX_END_H, Number(parsed.endH ?? 24)),
    )
    if (!Number.isFinite(startH) || !Number.isFinite(endH)) return fallback
    return { startH, endH }
  } catch {
    return fallback
  }
}

function writeWindow(key: string, v: DayWindow): void {
  try {
    localStorage.setItem(key, JSON.stringify(v))
  } catch {
    // not fatal
  }
}

function dispatch(key?: string): void {
  try {
    window.dispatchEvent(
      new CustomEvent(CALENDAR_PREFERENCES_CHANGED_EVENT, { detail: { key } }),
    )
  } catch {
    // not fatal
  }
}

export function dispatchCalendarPreferencesChanged(key?: string): void {
  dispatch(key)
}

export function isCalendarPreferenceKey(key: string): boolean {
  return ALL_KEYS.has(key)
}

// ---- show week numbers ----

export function readShowWeekNum(): boolean {
  return readBool(WEEKNUM_KEY, false)
}

export function writeShowWeekNum(v: boolean): void {
  writeBool(WEEKNUM_KEY, v)
  dispatch(WEEKNUM_KEY)
}

// ---- show tasks overlay ----

export function readShowTasks(): boolean {
  const raw = localStorage.getItem(SHOW_TASKS_KEY)
  return raw == null ? getCalMemory().showTasks : raw === '1'
}

export function writeShowTasks(v: boolean): void {
  writeBool(SHOW_TASKS_KEY, v)
  patchCalMemory({ showTasks: v })
  dispatch(SHOW_TASKS_KEY)
}

// ---- show birthdays overlay ----

export function readShowBirthdays(): boolean {
  const raw = localStorage.getItem(SHOW_BIRTHDAYS_KEY)
  return raw == null ? getCalMemory().showBirthdays : raw === '1'
}

export function writeShowBirthdays(v: boolean): void {
  writeBool(SHOW_BIRTHDAYS_KEY, v)
  patchCalMemory({ showBirthdays: v })
  dispatch(SHOW_BIRTHDAYS_KEY)
}

// ---- hidden birthday categories ----

export function readHiddenBdayCategories(): Set<string> {
  const m0 = getCalMemory()
  if (m0.hiddenBdayCategories.size > 0) {
    return new Set(m0.hiddenBdayCategories)
  }
  try {
    const raw = localStorage.getItem(HIDDEN_BDAY_CATS_KEY)
    if (!raw) return new Set()
    const arr = JSON.parse(raw) as unknown
    return Array.isArray(arr)
      ? new Set(arr.filter((x): x is string => typeof x === 'string'))
      : new Set()
  } catch {
    return new Set()
  }
}

export function writeHiddenBdayCategories(v: Set<string>): void {
  try {
    localStorage.setItem(HIDDEN_BDAY_CATS_KEY, JSON.stringify([...v]))
  } catch {
    // not fatal
  }
  patchCalMemory({ hiddenBdayCategories: v })
  dispatch(HIDDEN_BDAY_CATS_KEY)
}

// ---- zooms ----

export function readCalMainZoom(): number {
  return readNum(MAIN_ZOOM_KEY, ZOOM_DEFAULT, ZOOM_MIN, ZOOM_MAX)
}

export function writeCalMainZoom(v: number): void {
  writeNum(MAIN_ZOOM_KEY, v)
  dispatch(MAIN_ZOOM_KEY)
}

export function readCalSidebarZoom(): number {
  return readNum(SIDEBAR_ZOOM_KEY, ZOOM_DEFAULT, ZOOM_MIN, ZOOM_MAX)
}

export function writeCalSidebarZoom(v: number): void {
  writeNum(SIDEBAR_ZOOM_KEY, v)
  dispatch(SIDEBAR_ZOOM_KEY)
}

// ---- day / week height ----

export function readCalHourPx(): number {
  return readNum(HOUR_PX_KEY, HOUR_PX_DEFAULT, HOUR_PX_MIN, HOUR_PX_MAX)
}

export function writeCalHourPx(v: number): void {
  writeNum(HOUR_PX_KEY, v)
  dispatch(HOUR_PX_KEY)
}

// ---- calendar sort ----

export function readCalSort(): CalSort {
  const v = readStr(CAL_SORT_KEY, 'original')
  return v === 'name' ? 'name' : 'original'
}

export function writeCalSort(v: CalSort): void {
  writeStr(CAL_SORT_KEY, v)
  dispatch(CAL_SORT_KEY)
}

export function readCalSortReverse(): boolean {
  return readBool(CAL_SORT_REV_KEY, false)
}

export function writeCalSortReverse(v: boolean): void {
  writeBool(CAL_SORT_REV_KEY, v)
  dispatch(CAL_SORT_REV_KEY)
}

// ---- visible-hours window ----

export function readDayWindowOn(): boolean {
  return readBool(DAY_WINDOW_ON_KEY, false)
}

export function writeDayWindowOn(v: boolean): void {
  writeBool(DAY_WINDOW_ON_KEY, v)
  dispatch(DAY_WINDOW_ON_KEY)
}

export function readDayWindow(): DayWindow {
  return readWindow(DAY_WINDOW_KEY, DAY_WINDOW_DEFAULT)
}

export function writeDayWindow(v: DayWindow): void {
  writeWindow(DAY_WINDOW_KEY, v)
  dispatch(DAY_WINDOW_KEY)
}

export function readWeekendWindowOn(): boolean {
  return readBool(WEEKEND_WINDOW_ON_KEY, false)
}

export function writeWeekendWindowOn(v: boolean): void {
  writeBool(WEEKEND_WINDOW_ON_KEY, v)
  dispatch(WEEKEND_WINDOW_ON_KEY)
}

export function readWeekendWindow(): DayWindow {
  return readWindow(WEEKEND_WINDOW_KEY, WEEKEND_WINDOW_DEFAULT)
}

export function writeWeekendWindow(v: DayWindow): void {
  writeWindow(WEEKEND_WINDOW_KEY, v)
  dispatch(WEEKEND_WINDOW_KEY)
}

// ---- weather prefs (wrappers that also broadcast calendar event) ----

export function readWeatherLocationPref(): WeatherLocation | null {
  return readWeatherLocation()
}

export function writeWeatherLocationPref(v: WeatherLocation | null): void {
  writeWeatherLocation(v)
  if (v === null) writeWeatherCache(null)
  dispatch(WEATHER_LOCATION_KEY)
}

export function readWeatherUnitsPref(): WeatherUnits {
  return readWeatherUnits()
}

export function writeWeatherUnitsPref(v: WeatherUnits): void {
  writeWeatherUnits(v)
  dispatch(WEATHER_UNITS_KEY)
}

export function readWeatherRefreshMinPref(): number {
  return readWeatherRefresh()
}

export function writeWeatherRefreshMinPref(v: number): void {
  writeWeatherRefresh(v)
  dispatch(WEATHER_REFRESH_KEY)
}

export function readWeatherPastDaysPref(): number {
  return readWeatherPastDays()
}

export function writeWeatherPastDaysPref(v: number): void {
  writeWeatherPastDays(v)
  dispatch(WEATHER_PAST_DAYS_KEY)
}

// ---- weather provider / external panel / background prefs ----

export function readWeatherProviderPref(): WeatherProvider {
  return readWeatherProvider()
}

export function writeWeatherProviderPref(v: WeatherProvider): void {
  writeWeatherProvider(v)
  writeWeatherCache(null)
  dispatch(WEATHER_PROVIDER_KEY)
}

export function readWeatherCustomUrlPref(): string {
  return readWeatherCustomUrl()
}

export function writeWeatherCustomUrlPref(v: string): void {
  writeWeatherCustomUrl(v)
  writeWeatherCache(null)
  dispatch(WEATHER_CUSTOM_URL_KEY)
}

export function readWeatherExternalPanelPref(): WeatherExternalPanel {
  return readWeatherExternalPanel()
}

export function writeWeatherExternalPanelPref(v: WeatherExternalPanel): void {
  writeWeatherExternalPanel(v)
  dispatch(WEATHER_EXTERNAL_PANEL_KEY)
}

export function readWeatherYrPlacePref(): string {
  return readWeatherYrPlace()
}

export function writeWeatherYrPlacePref(v: string): void {
  writeWeatherYrPlace(v)
  dispatch(WEATHER_YR_PLACE_KEY)
}

export function readWeatherCustomEmbedUrlPref(): string {
  return readWeatherCustomEmbedUrl()
}

export function writeWeatherCustomEmbedUrlPref(v: string): void {
  writeWeatherCustomEmbedUrl(v)
  dispatch(WEATHER_CUSTOM_EMBED_URL_KEY)
}

export function readWeatherBackgroundPref(): boolean {
  return readWeatherBackground()
}

export function writeWeatherBackgroundPref(v: boolean): void {
  writeWeatherBackground(v)
  dispatch(WEATHER_BACKGROUND_KEY)
}

export function readWeatherToolbarIconPref(): boolean {
  return readWeatherToolbarIcon()
}

export function writeWeatherToolbarIconPref(v: boolean): void {
  writeWeatherToolbarIcon(v)
  dispatch(WEATHER_TOOLBAR_ICON_KEY)
}

export function readWeatherArchivePref(): boolean {
  return readWeatherArchive()
}

export function writeWeatherArchivePref(v: boolean): void {
  writeWeatherArchive(v)
  dispatch(WEATHER_ARCHIVE_KEY)
}
