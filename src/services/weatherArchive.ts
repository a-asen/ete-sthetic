// Local weather history. Off by default (see WEATHER archive pref):
// when the user activates it, every successful forecast fetch is merged
// into an IndexedDB archive, and visible dates outside the live forecast
// window are backfilled from Open-Meteo's historical archive API.
//
// The archive is keyed by provider + source + location + units, so a
// forecast in Celsius never mixes with one in Fahrenheit. Custom JSON
// providers are stored as-is but are not backfilled (their history is
// whatever the endpoint returns).

import { addDays, dayKey } from './caldate'
import {
  fetchArchiveWeather,
  type DailyForecast,
  type HourlyForecast,
  type WeatherLocation,
  type WeatherProvider,
  type WeatherUnits,
} from './weather'

const DB_NAME = 'ete-sthetic-weather'
const DB_VERSION = 1
const DAY_STORE = 'days'
const HOUR_STORE = 'hours'

// ERA5 re-analysis lags real time by roughly five days. Leaving a small
// margin avoids requesting rows the archive will still return as null.
export const WEATHER_ARCHIVE_DELAY_DAYS = 5
// Open-Meteo handles 31-day chunks comfortably and keeps a long month
// view to at most two requests.
const CHUNK_DAYS = 31

export interface WeatherArchiveScope {
  location: WeatherLocation
  units: WeatherUnits
  provider: WeatherProvider
  sourceUrl: string
}

interface ArchivedDay extends DailyForecast {
  id: string
  scope: string
  updatedAt: number
}

interface ArchivedHour extends HourlyForecast {
  id: string
  scope: string
  updatedAt: number
}

export interface WeatherArchiveResult {
  daily: DailyForecast[]
  hourly: HourlyForecast[]
}

export function weatherArchiveScopeKey(scope: WeatherArchiveScope): string {
  const lat = scope.location.latitude.toFixed(4)
  const lon = scope.location.longitude.toFixed(4)
  return `${scope.provider}|${scope.sourceUrl}|${lat},${lon}|${scope.units}`
}

let dbPromise: Promise<IDBDatabase | null> | null = null

function openDb(): Promise<IDBDatabase | null> {
  if (typeof indexedDB === 'undefined') return Promise.resolve(null)
  if (dbPromise) return dbPromise
  dbPromise = new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, DB_VERSION)
    req.onupgradeneeded = () => {
      const db = req.result
      if (!db.objectStoreNames.contains(DAY_STORE)) {
        db.createObjectStore(DAY_STORE, { keyPath: 'id' })
      }
      if (!db.objectStoreNames.contains(HOUR_STORE)) {
        db.createObjectStore(HOUR_STORE, { keyPath: 'id' })
      }
    }
    req.onsuccess = () => resolve(req.result)
    req.onerror = () => {
      dbPromise = null
      reject(req.error)
    }
  })
  return dbPromise
}

function getAll<T>(
  db: IDBDatabase,
  store: string,
  range: IDBKeyRange,
): Promise<T[]> {
  return new Promise((resolve, reject) => {
    const req = db.transaction(store, 'readonly').objectStore(store).getAll(range)
    req.onsuccess = () => resolve(req.result as T[])
    req.onerror = () => reject(req.error)
  })
}

// Merge daily + hourly rows into the archive. Later writes for the same
// key replace earlier ones (a fresh forecast beats an old backfill).
export async function saveWeatherArchive(
  scope: WeatherArchiveScope,
  daily: DailyForecast[],
  hourly: HourlyForecast[],
): Promise<void> {
  if (daily.length === 0 && hourly.length === 0) return
  const db = await openDb()
  if (!db) return
  const scopeKey = weatherArchiveScopeKey(scope)
  const now = Date.now()
  await new Promise<void>((resolve, reject) => {
    const tx = db.transaction([DAY_STORE, HOUR_STORE], 'readwrite')
    const days = tx.objectStore(DAY_STORE)
    const hours = tx.objectStore(HOUR_STORE)
    for (const d of daily) {
      days.put({
        id: `${scopeKey}|${d.dayKey}`,
        scope: scopeKey,
        ...d,
        updatedAt: now,
      } satisfies ArchivedDay)
    }
    for (const h of hourly) {
      hours.put({
        id: `${scopeKey}|${h.key}`,
        scope: scopeKey,
        ...h,
        updatedAt: now,
      } satisfies ArchivedHour)
    }
    tx.oncomplete = () => resolve()
    tx.onerror = () => reject(tx.error)
    tx.onabort = () => reject(tx.error)
  })
}

export async function loadWeatherArchive(
  scope: WeatherArchiveScope,
  startDay: string,
  endDay: string,
): Promise<WeatherArchiveResult> {
  const db = await openDb()
  if (!db) return { daily: [], hourly: [] }
  const scopeKey = weatherArchiveScopeKey(scope)
  const [days, hours] = await Promise.all([
    getAll<ArchivedDay>(
      db,
      DAY_STORE,
      IDBKeyRange.bound(`${scopeKey}|${startDay}`, `${scopeKey}|${endDay}`),
    ),
    getAll<ArchivedHour>(
      db,
      HOUR_STORE,
      IDBKeyRange.bound(
        `${scopeKey}|${startDay}`,
        `${scopeKey}|${endDay}\uffff`,
      ),
    ),
  ])
  return {
    daily: days.map(({ dayKey, tempMin, tempMax, code }) => ({
      dayKey,
      tempMin,
      tempMax,
      code,
    })),
    hourly: hours.map(({ key, dayKey, hour, temp, code, precip, wind }) => ({
      key,
      dayKey,
      hour,
      temp,
      code,
      ...(precip !== undefined ? { precip } : {}),
      ...(wind !== undefined ? { wind } : {}),
    })),
  }
}

function isDayKey(value: string): boolean {
  return /^\d{4}-\d{2}-\d{2}$/.test(value)
}

function dayKeyDate(key: string): Date {
  const [y, m, d] = key.split('-').map(Number)
  return new Date(y, m - 1, d)
}

function dayKeyAfter(key: string, days: number): string {
  return dayKey(addDays(dayKeyDate(key), days))
}

// Backfill [startDay, endDay] from Open-Meteo's archive in chunks. The
// caller must clamp endDay to today - WEATHER_ARCHIVE_DELAY_DAYS.
export async function backfillWeatherArchive(
  scope: WeatherArchiveScope,
  startDay: string,
  endDay: string,
  signal?: AbortSignal,
): Promise<WeatherArchiveResult> {
  const combined: WeatherArchiveResult = { daily: [], hourly: [] }
  if (scope.provider !== 'open-meteo') return combined
  if (!isDayKey(startDay) || !isDayKey(endDay) || startDay > endDay) {
    return combined
  }
  let cursor = startDay
  while (cursor <= endDay) {
    if (signal?.aborted) throw new DOMException('Aborted', 'AbortError')
    const chunkEnd =
      dayKeyAfter(cursor, CHUNK_DAYS - 1) < endDay
        ? dayKeyAfter(cursor, CHUNK_DAYS - 1)
        : endDay
    const result = await fetchArchiveWeather(
      scope.location,
      scope.units,
      cursor,
      chunkEnd,
      signal,
    )
    await saveWeatherArchive(scope, result.daily, result.hourly)
    combined.daily.push(...result.daily)
    combined.hourly.push(...result.hourly)
    cursor = dayKeyAfter(chunkEnd, 1)
  }
  return combined
}
