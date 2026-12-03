import { fetch as tauriFetch } from '@tauri-apps/plugin-http'

// Daily-forecast overlay for the calendar grid. Backend: Open-Meteo's
// free forecast API (no key, no rate-limit headers in practice). One
// request returns ~7 days of daily max / min / weather-code which is
// what the month/week views need; v1 doesn't surface the hourly strip
// (that's its own per-view rendering pass).
//
// Storage: location + units in localStorage (per-machine pref), with
// the latest fetched forecast cached alongside for a short TTL so
// view switches don't re-hit the network.

export const LOCATION_KEY = 'ete-sthetic.cal.weather.location'
export const UNITS_KEY = 'ete-sthetic.cal.weather.units'
export const REFRESH_KEY = 'ete-sthetic.cal.weather.refreshMin'
export const PAST_DAYS_KEY = 'ete-sthetic.cal.weather.pastDays'
export const PROVIDER_KEY = 'ete-sthetic.cal.weather.provider'
export const CUSTOM_URL_KEY = 'ete-sthetic.cal.weather.customUrl'
export const EXTERNAL_PANEL_KEY = 'ete-sthetic.cal.weather.externalPanel'
export const YR_PLACE_KEY = 'ete-sthetic.cal.weather.yrPlace'
export const CUSTOM_EMBED_URL_KEY = 'ete-sthetic.cal.weather.customEmbedUrl'
export const BACKGROUND_KEY = 'ete-sthetic.cal.weather.background'
export const TOOLBAR_ICON_KEY = 'ete-sthetic.cal.weather.toolbarIcon'
export const ARCHIVE_KEY = 'ete-sthetic.cal.weather.archive'
const CACHE_KEY = 'ete-sthetic.cal.weather.cache'
// Bump when the hourly payload gains fields the UI now relies on, so a
// cached forecast without them is refreshed instead of rendering blanks.
export const HOURLY_DETAIL_VERSION = 2

export type WeatherProvider = 'open-meteo' | 'custom-json'
export type WeatherExternalPanel = 'none' | 'yr' | 'custom'

export const WEATHER_PROVIDER_OPTIONS: { value: WeatherProvider; label: string }[] = [
  { value: 'open-meteo', label: 'Open-Meteo' },
  { value: 'custom-json', label: 'Custom JSON' },
]

export const WEATHER_EXTERNAL_PANEL_OPTIONS: { value: WeatherExternalPanel; label: string }[] = [
  { value: 'none', label: 'None' },
  { value: 'yr', label: 'Yr.no table' },
  { value: 'custom', label: 'Custom URL' },
]

// Cache TTL when refreshMin <= 0 (manual). Otherwise the periodic
// refresh in CalendarView handles the cadence.
const DEFAULT_REFRESH_MIN = 60
// How many days of *observed past* weather to fetch alongside the
// forecast. Open-Meteo's forecast endpoint accepts past_days 0..92 in
// the same single request, so scrolling back a couple of weeks still
// shows actual weather rather than blank cells.
const DEFAULT_PAST_DAYS = 14
const FORECAST_DAYS = 7

export type WeatherUnits = 'metric' | 'imperial'

export interface WeatherLocation {
  // -90..90 / -180..180. Empty / out-of-range = "no location set" — no
  // requests fire until the user enters something valid.
  latitude: number
  longitude: number
  // User-friendly label (e.g. "Tromsø") — display-only.
  label: string
}

export interface DailyForecast {
  // ISO YYYY-MM-DD; matches `dayKey()`'s format so the grid can look
  // up by day directly.
  dayKey: string
  tempMin: number
  tempMax: number
  // Open-Meteo WMO weather code (0..99). Mapped to an emoji + label
  // by `weatherIcon()` / `weatherLabel()`.
  code: number
}

export interface HourlyForecast {
  // `YYYY-MM-DD@HH` — same dayKey() prefix as DailyForecast, with the
  // hour-of-day appended so the time-grid can look up per-hour
  // directly. Hour is local (Open-Meteo's `timezone=auto` aligns the
  // hourly entries with the user's locale).
  key: string
  // Convenience copies of the components so callers don't have to
  // re-parse the key on every render.
  dayKey: string
  hour: number
  temp: number
  // Open-Meteo WMO weather code (0..99). Same mapping as DailyForecast.
  code: number
  // Precipitation amount for the hour, in millimetres (metric) or
  // inches (imperial). Optional for back-compat with older caches and
  // custom endpoints that don't provide it.
  precip?: number
  // Wind speed, in m/s (metric) or mph (imperial). Optional for the
  // same reason.
  wind?: number
}

export interface WeatherCache {
  fetchedAt: number
  location: WeatherLocation
  units: WeatherUnits
  // The history horizon (past_days) the cache was fetched with. Used
  // by the staleness check so changing the pref forces a refetch
  // with the new horizon. Older caches without this field decode as
  // undefined and are treated as stale.
  pastDays?: number
  // Provider + source URL the cache was fetched from. Lets the grid
  // decide whether a stored cache is still valid when the user switches
  // provider or custom endpoint. Missing fields decode safely as the
  // legacy Open-Meteo default.
  provider?: WeatherProvider
  sourceUrl?: string
  daily: DailyForecast[]
  // Hourly forecast for the same window. Optional for back-compat —
  // older caches missing this field decode as an empty array, and the
  // next refresh repopulates.
  hourly?: HourlyForecast[]
  // Shape version for the hourly payload. Caches written before the
  // precipitation/wind fields existed decode as undefined and are
  // treated as stale.
  hourlyDetailsVersion?: number
}

// ---- location / units / refresh prefs ----

export function readWeatherLocation(): WeatherLocation | null {
  try {
    const raw = localStorage.getItem(LOCATION_KEY)
    if (!raw) return null
    const parsed = JSON.parse(raw) as Partial<WeatherLocation>
    const lat = Number(parsed.latitude)
    const lon = Number(parsed.longitude)
    if (!Number.isFinite(lat) || !Number.isFinite(lon)) return null
    if (lat < -90 || lat > 90 || lon < -180 || lon > 180) return null
    return {
      latitude: lat,
      longitude: lon,
      label: typeof parsed.label === 'string' ? parsed.label : '',
    }
  } catch {
    return null
  }
}

export function writeWeatherLocation(loc: WeatherLocation | null): void {
  try {
    if (loc === null) localStorage.removeItem(LOCATION_KEY)
    else localStorage.setItem(LOCATION_KEY, JSON.stringify(loc))
  } catch {
    // Not fatal — the in-session state still works.
  }
}

export function readWeatherUnits(): WeatherUnits {
  try {
    return localStorage.getItem(UNITS_KEY) === 'imperial'
      ? 'imperial'
      : 'metric'
  } catch {
    return 'metric'
  }
}

export function writeWeatherUnits(units: WeatherUnits): void {
  try {
    localStorage.setItem(UNITS_KEY, units)
  } catch {
    // Non-fatal.
  }
}

export function readWeatherRefresh(): number {
  try {
    const raw = localStorage.getItem(REFRESH_KEY)
    if (raw == null) return DEFAULT_REFRESH_MIN
    const n = Number(raw)
    if (!Number.isFinite(n) || n < 0) return DEFAULT_REFRESH_MIN
    return n
  } catch {
    return DEFAULT_REFRESH_MIN
  }
}

export function writeWeatherRefresh(min: number): void {
  try {
    localStorage.setItem(REFRESH_KEY, String(min))
  } catch {
    // Non-fatal.
  }
}

export const WEATHER_REFRESH_OPTIONS = [0, 30, 60, 240, 720] as const

export function readWeatherPastDays(): number {
  try {
    const raw = localStorage.getItem(PAST_DAYS_KEY)
    if (raw == null) return DEFAULT_PAST_DAYS
    const n = Number(raw)
    if (!Number.isFinite(n) || n < 0) return DEFAULT_PAST_DAYS
    // Open-Meteo caps past_days at 92 on the forecast endpoint.
    return Math.min(92, Math.floor(n))
  } catch {
    return DEFAULT_PAST_DAYS
  }
}

export function writeWeatherPastDays(days: number): void {
  try {
    localStorage.setItem(PAST_DAYS_KEY, String(Math.max(0, Math.min(92, days))))
  } catch {
    // Non-fatal.
  }
}

// ---- provider / external panel / background prefs ----

export function readWeatherProvider(): WeatherProvider {
  try {
    const raw = localStorage.getItem(PROVIDER_KEY)
    return raw === 'custom-json' ? 'custom-json' : 'open-meteo'
  } catch {
    return 'open-meteo'
  }
}

export function writeWeatherProvider(v: WeatherProvider): void {
  try {
    localStorage.setItem(PROVIDER_KEY, v === 'custom-json' ? 'custom-json' : 'open-meteo')
  } catch {
    // Non-fatal.
  }
}

export function readWeatherCustomUrl(): string {
  try {
    return localStorage.getItem(CUSTOM_URL_KEY) ?? ''
  } catch {
    return ''
  }
}

export function writeWeatherCustomUrl(v: string): void {
  try {
    localStorage.setItem(CUSTOM_URL_KEY, v)
  } catch {
    // Non-fatal.
  }
}

export function readWeatherExternalPanel(): WeatherExternalPanel {
  try {
    const raw = localStorage.getItem(EXTERNAL_PANEL_KEY)
    if (raw === 'yr' || raw === 'custom') return raw
    return 'none'
  } catch {
    return 'none'
  }
}

export function writeWeatherExternalPanel(v: WeatherExternalPanel): void {
  try {
    localStorage.setItem(
      EXTERNAL_PANEL_KEY,
      v === 'yr' || v === 'custom' ? v : 'none',
    )
  } catch {
    // Non-fatal.
  }
}

export function readWeatherYrPlace(): string {
  try {
    return localStorage.getItem(YR_PLACE_KEY) ?? ''
  } catch {
    return ''
  }
}

export function writeWeatherYrPlace(v: string): void {
  try {
    localStorage.setItem(YR_PLACE_KEY, v)
  } catch {
    // Non-fatal.
  }
}

export function readWeatherCustomEmbedUrl(): string {
  try {
    return localStorage.getItem(CUSTOM_EMBED_URL_KEY) ?? ''
  } catch {
    return ''
  }
}

export function writeWeatherCustomEmbedUrl(v: string): void {
  try {
    localStorage.setItem(CUSTOM_EMBED_URL_KEY, v)
  } catch {
    // Non-fatal.
  }
}

export function readWeatherBackground(): boolean {
  try {
    return localStorage.getItem(BACKGROUND_KEY) === '1'
  } catch {
    return false
  }
}

export function writeWeatherBackground(v: boolean): void {
  try {
    localStorage.setItem(BACKGROUND_KEY, v ? '1' : '0')
  } catch {
    // Non-fatal.
  }
}

// Optional shortcut to the weather detail popover in the calendar
// toolbar. Off by default: the forecast already lives in the grid, so
// the extra button is opt-in.
export function readWeatherToolbarIcon(): boolean {
  try {
    return localStorage.getItem(TOOLBAR_ICON_KEY) === '1'
  } catch {
    return false
  }
}

export function writeWeatherToolbarIcon(v: boolean): void {
  try {
    localStorage.setItem(TOOLBAR_ICON_KEY, v ? '1' : '0')
  } catch {
    // Non-fatal.
  }
}

// Off by default: only start keeping a local weather archive once the
// user explicitly activates it in Settings → Calendar → Weather.
export function readWeatherArchive(): boolean {
  try {
    return localStorage.getItem(ARCHIVE_KEY) === '1'
  } catch {
    return false
  }
}

export function writeWeatherArchive(v: boolean): void {
  try {
    localStorage.setItem(ARCHIVE_KEY, v ? '1' : '0')
  } catch {
    // Non-fatal.
  }
}

// History horizons offered in the settings popover. 0 = forecast only;
// the rest are common "look back" windows. 92 is the API's hard cap on
// the forecast endpoint — anything older needs the archive endpoint
// which is a separate fetch path we haven't wired yet.
export const WEATHER_PAST_DAYS_OPTIONS = [0, 7, 14, 30, 60, 92] as const

// ---- cache ----

export function readWeatherCache(): WeatherCache | null {
  try {
    const raw = localStorage.getItem(CACHE_KEY)
    if (!raw) return null
    const parsed = JSON.parse(raw) as Partial<WeatherCache>
    if (
      typeof parsed.fetchedAt !== 'number' ||
      !parsed.location ||
      !Array.isArray(parsed.daily)
    ) {
      return null
    }
    return parsed as WeatherCache
  } catch {
    return null
  }
}

export function writeWeatherCache(cache: WeatherCache | null): void {
  try {
    if (cache === null) localStorage.removeItem(CACHE_KEY)
    else localStorage.setItem(CACHE_KEY, JSON.stringify(cache))
  } catch {
    // Non-fatal.
  }
}

// ---- cache source matching ----

// Returns true when a decoded cache was produced by the requested provider
// and (for custom JSON) the same endpoint URL. Missing fields are decoded
// safely: old caches without provider/sourceUrl are treated as Open-Meteo.
export function cacheSourceMatches(
  cache: WeatherCache | null,
  provider: WeatherProvider,
  sourceUrl: string,
): boolean {
  if (!cache) return false
  const cacheProvider = cache.provider ?? 'open-meteo'
  if (provider !== cacheProvider) return false
  if (provider === 'custom-json') {
    return (cache.sourceUrl ?? '') === sourceUrl
  }
  return true
}

// ---- condition tint helper ----

export type WeatherConditionBucket =
  | 'clear'
  | 'partly'
  | 'cloud'
  | 'fog'
  | 'rain'
  | 'snow'
  | 'thunder'

export function weatherConditionBucket(code: number): WeatherConditionBucket {
  if (code === 0) return 'clear'
  if (code === 1 || code === 2) return 'partly'
  if (code === 3) return 'cloud'
  if (code === 45 || code === 48) return 'fog'
  if ((code >= 51 && code <= 67) || (code >= 80 && code <= 82)) return 'rain'
  if ((code >= 71 && code <= 77) || code === 85 || code === 86) return 'snow'
  if (code >= 95 && code <= 99) return 'thunder'
  return 'clear'
}

// Subtle CSS color-mix tints suitable for both light and dark surfaces.
// The mix is against transparent so it layers over the calendar grid cells.
export function weatherConditionTint(code: number): string {
  const base: Record<WeatherConditionBucket, string> = {
    clear: '#f59e0b',
    partly: '#f59e0b',
    cloud: '#94a3b8',
    fog: '#94a3b8',
    rain: '#3b82f6',
    snow: '#e2e8f0',
    thunder: '#8b5cf6',
  }
  const opacity: Record<WeatherConditionBucket, number> = {
    clear: 0.12,
    partly: 0.08,
    cloud: 0.1,
    fog: 0.1,
    rain: 0.1,
    snow: 0.14,
    thunder: 0.12,
  }
  const bucket = weatherConditionBucket(code)
  return `color-mix(in oklab, ${base[bucket]} ${opacity[bucket] * 100}%, transparent)`
}

// ---- Yr.no helpers ----

const YR_ID_RE = /^\d+-\d+$/

// Extract a canonical Yr place ID (e.g. "1-72837") from a raw ID or an
// official Yr place/widget URL. Other hosts and unrelated text are rejected.
export function parseYrPlaceId(input: string): string | null {
  const value = input.trim()
  if (YR_ID_RE.test(value)) return value
  try {
    const url = new URL(value)
    if (url.protocol !== 'https:' || !/(^|\.)yr\.no$/i.test(url.hostname)) {
      return null
    }
    const match = url.pathname.match(/\/(\d+-\d+)(?:\/|$)/)
    return match?.[1] ?? null
  } catch {
    return null
  }
}

function yrLanguage(): { lang: string; content: string } {
  const lang = (typeof navigator !== 'undefined' ? navigator.language : 'en').toLowerCase()
  if (lang.startsWith('nb')) return { lang: 'nb', content: 'innhold' }
  if (lang.startsWith('nn')) return { lang: 'nn', content: 'innhald' }
  if (lang.startsWith('se') || lang.startsWith('sme')) {
    return { lang: 'sme', content: 'sisdoallu' }
  }
  return { lang: 'en', content: 'content' }
}

function isDarkTheme(): boolean {
  if (typeof document === 'undefined') return false
  return document.documentElement.getAttribute('data-theme') === 'dark'
}

// Official Yr 8-day table embed URL, unchanged apart from language and dark mode.
export function buildYrTableUrl(placeId: string, dark?: boolean): string {
  const id = parseYrPlaceId(placeId)
  if (!id) return ''
  const { lang, content } = yrLanguage()
  const mode = (dark ?? isDarkTheme()) ? '?mode=dark' : ''
  return `https://www.yr.no/${lang}/${content}/${id}/table.html${mode}`
}

// Official full forecast with per-day and hourly details.
export function buildYrForecastUrl(placeId: string): string {
  const id = parseYrPlaceId(placeId)
  if (!id) return ''
  const { lang } = yrLanguage()
  return `https://www.yr.no/${lang}/forecast/daily-table/${id}/`
}

// ---- custom URL expansion ----

export interface WeatherUrlContext {
  lat: number
  lon: number
  label: string
  units: WeatherUnits
  theme: 'light' | 'dark'
  day?: string // YYYY-MM-DD
}

// Expand a custom URL template with the given context. Only http/https
// templates are accepted. Returns null for invalid/unsafe URLs. Text fields
// are encoded; {units} becomes celsius|fahrenheit to match Open-Meteo.
export function expandCustomWeatherUrl(
  template: string,
  ctx: WeatherUrlContext,
): string | null {
  const t = template.trim()
  if (!/^https?:\/\//i.test(t)) return null

  const expanded = t
    .replace(/\{lat\}/g, encodeURIComponent(String(ctx.lat)))
    .replace(/\{lon\}/g, encodeURIComponent(String(ctx.lon)))
    .replace(/\{label\}/g, encodeURIComponent(ctx.label))
    .replace(/\{units\}/g, ctx.units === 'imperial' ? 'fahrenheit' : 'celsius')
    .replace(/\{theme\}/g, ctx.theme)
    .replace(/\{day(?:=YYYY-MM-DD)?\}/g, ctx.day ?? 'YYYY-MM-DD')

  // Reject anything that didn't look like a safe http(s) URL after expansion
  // (e.g. a placeholder escaping the scheme, or a javascript: injection).
  if (!/^https?:\/\//i.test(expanded)) return null

  try {
    new URL(expanded)
  } catch {
    return null
  }
  return expanded
}

// Validate a ready-to-use (static) http(s) URL. Used by the custom external
// panel when there is no native location to expand placeholders with: the
// URL must already be complete, so unresolved braces are rejected. The same
// helper keeps the toolbar, detail popover and settings validation in sync.
export function isStaticWeatherUrl(raw: string): boolean {
  const value = raw.trim()
  if (!value || value.includes('{') || value.includes('}')) return false
  // Require a non-empty host right after the scheme: `https://` alone and
  // the surprising `https:///path` (which URL turns into host "path") are
  // both rejected.
  if (!/^https?:\/\/[^/\\\s]/i.test(value)) return false
  try {
    const url = new URL(value)
    if (url.protocol !== 'http:' && url.protocol !== 'https:') return false
    return url.hostname.length > 0
  } catch {
    return false
  }
}

// ---- fetch ----

interface OpenMeteoResponse {
  daily?: {
    time?: string[]
    temperature_2m_max?: number[]
    temperature_2m_min?: number[]
    weather_code?: number[]
  }
  hourly?: {
    time?: string[]
    temperature_2m?: number[]
    weather_code?: number[]
    precipitation?: number[]
    windspeed_10m?: number[]
  }
}

export interface WeatherFetchResult {
  daily: DailyForecast[]
  hourly: HourlyForecast[]
}

// Pull the next 7 days plus the configured past horizon. Open-Meteo's
// forecast endpoint returns dates already in the local timezone (we
// pass `timezone=auto`) so each entry's `time[i]` is a `YYYY-MM-DD`
// matching dayKey(). When `pastDays > 0`, history rows come back in
// the same array — the grid keys them by date and renders them the
// same way it renders forecast rows.
export async function fetchWeather(
  location: WeatherLocation,
  units: WeatherUnits,
  signal?: AbortSignal,
  pastDays: number = readWeatherPastDays(),
): Promise<WeatherFetchResult> {
  const clampedPast = Math.max(0, Math.min(92, Math.floor(pastDays)))
  const params = new URLSearchParams({
    latitude: String(location.latitude),
    longitude: String(location.longitude),
    daily: 'temperature_2m_max,temperature_2m_min,weather_code',
    hourly: 'temperature_2m,weather_code,precipitation,windspeed_10m',
    timezone: 'auto',
    temperature_unit: units === 'imperial' ? 'fahrenheit' : 'celsius',
    precipitation_unit: units === 'imperial' ? 'inch' : 'mm',
    wind_speed_unit: units === 'imperial' ? 'mph' : 'ms',
    forecast_days: String(FORECAST_DAYS),
    past_days: String(clampedPast),
  })
  const url = `https://api.open-meteo.com/v1/forecast?${params.toString()}`
  const res = await tauriFetch(url, {
    method: 'GET',
    headers: { Accept: 'application/json' },
    signal,
  })
  if (!res.ok) {
    throw new Error(`HTTP ${res.status} ${res.statusText || ''}`.trim())
  }
  const body = (await res.json()) as OpenMeteoResponse
  return parseOpenMeteoWeather(body)
}

// Map an Open-Meteo forecast/archive response to the app's shape. Shared
// by the live forecast and the historical archive API, which use the
// same response structure. Invalid (often null) rows are skipped — the
// archive can lag a few days behind "today".
function parseOpenMeteoWeather(body: OpenMeteoResponse): WeatherFetchResult {
  const d = body.daily
  if (
    !d ||
    !Array.isArray(d.time) ||
    !Array.isArray(d.temperature_2m_max) ||
    !Array.isArray(d.temperature_2m_min) ||
    !Array.isArray(d.weather_code)
  ) {
    throw new Error('Unexpected Open-Meteo response shape.')
  }
  const daily: DailyForecast[] = []
  const n = Math.min(
    d.time.length,
    d.temperature_2m_max.length,
    d.temperature_2m_min.length,
    d.weather_code.length,
  )
  for (let i = 0; i < n; i++) {
    const tempMax = d.temperature_2m_max[i]
    const tempMin = d.temperature_2m_min[i]
    const code = d.weather_code[i]
    if (
      !isWeatherNumber(tempMax) ||
      !isWeatherNumber(tempMin) ||
      !isWmoCode(code)
    ) {
      continue
    }
    daily.push({ dayKey: d.time[i], tempMax, tempMin, code })
  }
  // Hourly is optional in the response shape (we ask for it, but
  // robust to a backend hiccup or older snapshot): just skip when
  // missing.
  const hourly: HourlyForecast[] = []
  const h = body.hourly
  if (
    h &&
    Array.isArray(h.time) &&
    Array.isArray(h.temperature_2m) &&
    Array.isArray(h.weather_code)
  ) {
    const m = Math.min(
      h.time.length,
      h.temperature_2m.length,
      h.weather_code.length,
    )
    for (let i = 0; i < m; i++) {
      // Open-Meteo returns hourly entries as `YYYY-MM-DDTHH:MM`. Split
      // into a separate dayKey + hour for cheap lookup.
      const ts = h.time[i]
      const tMatch = ts.match(/^(\d{4}-\d{2}-\d{2})T(\d{2}):/)
      if (!tMatch) continue
      const dayKey = tMatch[1]
      const hour = Number(tMatch[2])
      const temp = h.temperature_2m[i]
      const code = h.weather_code[i]
      if (!isWeatherNumber(temp) || !isWmoCode(code)) continue
      const entry: HourlyForecast = {
        key: `${dayKey}@${tMatch[2]}`,
        dayKey,
        hour,
        temp,
        code,
      }
      // Precipitation/wind are optional in the response: keep them
      // only when the arrays contain a finite value for this hour.
      const precip = h.precipitation?.[i]
      const wind = h.windspeed_10m?.[i]
      if (isWeatherNumber(precip)) entry.precip = precip
      if (isWeatherNumber(wind)) entry.wind = wind
      hourly.push(entry)
    }
  }
  return { daily, hourly }
}

// Historical re-analysis (ERA5) for days outside the ~92-day forecast
// window. The archive lags real time by ~5 days, so callers should not
// request recent dates. Only wired for the native Open-Meteo provider.
export async function fetchArchiveWeather(
  location: WeatherLocation,
  units: WeatherUnits,
  startDay: string,
  endDay: string,
  signal?: AbortSignal,
): Promise<WeatherFetchResult> {
  const params = new URLSearchParams({
    latitude: String(location.latitude),
    longitude: String(location.longitude),
    start_date: startDay,
    end_date: endDay,
    daily: 'temperature_2m_max,temperature_2m_min,weather_code',
    hourly: 'temperature_2m,weather_code,precipitation,windspeed_10m',
    timezone: 'auto',
    temperature_unit: units === 'imperial' ? 'fahrenheit' : 'celsius',
    precipitation_unit: units === 'imperial' ? 'inch' : 'mm',
    wind_speed_unit: units === 'imperial' ? 'mph' : 'ms',
  })
  const url = `https://archive-api.open-meteo.com/v1/archive?${params.toString()}`
  const res = await tauriFetch(url, {
    method: 'GET',
    headers: { Accept: 'application/json' },
    signal,
  })
  if (!res.ok) {
    throw new Error(`HTTP ${res.status} ${res.statusText || ''}`.trim())
  }
  const body = (await res.json()) as OpenMeteoResponse
  return parseOpenMeteoWeather(body)
}

// Strict finite-number check: numbers only, no string/null coercion.
function isWeatherNumber(value: unknown): value is number {
  return typeof value === 'number' && Number.isFinite(value)
}

// WMO weather code: a finite integer in the documented 0..99 range.
function isWmoCode(value: unknown): value is number {
  return (
    typeof value === 'number' &&
    Number.isInteger(value) &&
    value >= 0 &&
    value <= 99
  )
}

// Validate a real calendar date (rejects e.g. 2026-02-30 and 2026-13-01).
function isRealWeatherDate(value: string): boolean {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value)
  if (!m) return false
  const year = Number(m[1])
  const month = Number(m[2])
  const day = Number(m[3])
  const dt = new Date(Date.UTC(year, month - 1, day))
  return (
    dt.getUTCFullYear() === year &&
    dt.getUTCMonth() === month - 1 &&
    dt.getUTCDate() === day
  )
}

// Parse both supported hourly stamps: `YYYY-MM-DD@HH` (the internal key
// form) and `YYYY-MM-DDTHH:MM` (Open-Meteo style). Minutes are validated but
// not stored; the grid only indexes whole hours.
function parseHourlyStamp(
  value: string,
): { dayKey: string; hour: number; hourText: string } | null {
  const m = /^(\d{4}-\d{2}-\d{2})[T@](\d{2})(?::(\d{2}))?$/.exec(value)
  if (!m) return null
  const dayKey = m[1]
  if (!isRealWeatherDate(dayKey)) return null
  const hour = Number(m[2])
  if (hour < 0 || hour > 23) return null
  if (m[3] !== undefined) {
    const minute = Number(m[3])
    if (minute < 0 || minute > 59) return null
  }
  return { dayKey, hour, hourText: m[2] }
}

// Pure mapping from a decoded custom JSON body to the internal forecast shape.
// Exported so the validation logic can be unit-tested without a network call.
export function parseCustomWeatherResponse(
  body: unknown,
  sourceUrl: string,
): { result: WeatherFetchResult; sourceUrl: string } {
  const b = body as { daily?: unknown[]; hourly?: unknown[] }
  if (!b || !Array.isArray(b.daily)) {
    throw new Error('Custom weather JSON must contain a daily array.')
  }

  const daily: DailyForecast[] = []
  for (const row of b.daily) {
    if (!row || typeof row !== 'object') continue
    const r = row as Record<string, unknown>
    const dayKey =
      typeof r.date === 'string'
        ? r.date
        : typeof r.dayKey === 'string'
          ? r.dayKey
          : ''
    if (!isRealWeatherDate(dayKey)) continue
    const tempMin = r.tempMin
    const tempMax = r.tempMax
    const code = r.code
    if (
      !isWeatherNumber(tempMin) ||
      !isWeatherNumber(tempMax) ||
      !isWmoCode(code)
    ) {
      continue
    }
    daily.push({ dayKey, tempMin, tempMax, code })
  }

  const hourly: HourlyForecast[] = []
  if (Array.isArray(b.hourly)) {
    for (const row of b.hourly) {
      if (!row || typeof row !== 'object') continue
      const r = row as Record<string, unknown>
      const time =
        typeof r.time === 'string'
          ? r.time
          : typeof r.key === 'string'
            ? r.key
            : ''
      const stamp = parseHourlyStamp(time)
      if (!stamp) continue
      const temp = r.temp
      const code = r.code
      if (!isWeatherNumber(temp) || !isWmoCode(code)) continue
      const precip = r.precip ?? r.precipitation
      const wind = r.wind ?? r.windspeed ?? r.windSpeed
      const entry: HourlyForecast = {
        key: `${stamp.dayKey}@${stamp.hourText}`,
        dayKey: stamp.dayKey,
        hour: stamp.hour,
        temp,
        code,
      }
      if (isWeatherNumber(precip)) entry.precip = precip
      if (isWeatherNumber(wind)) entry.wind = wind
      hourly.push(entry)
    }
  }

  if (daily.length === 0) {
    throw new Error(
      'Custom weather JSON had no valid daily entries. Expected {date, tempMin, tempMax, code}.',
    )
  }

  return { result: { daily, hourly }, sourceUrl }
}

export async function fetchCustomWeatherJson(
  template: string,
  location: WeatherLocation,
  units: WeatherUnits,
  signal?: AbortSignal,
  day?: string,
): Promise<{ result: WeatherFetchResult; sourceUrl: string }> {
  const ctx: WeatherUrlContext = {
    lat: location.latitude,
    lon: location.longitude,
    label: location.label,
    units,
    theme: isDarkTheme() ? 'dark' : 'light',
    day,
  }
  const url = expandCustomWeatherUrl(template, ctx)
  if (!url) {
    throw new Error('Invalid custom weather URL template. Must start with http:// or https://.')
  }

  const res = await tauriFetch(url, {
    method: 'GET',
    headers: { Accept: 'application/json' },
    signal,
  })
  if (!res.ok) {
    throw new Error(`HTTP ${res.status} ${res.statusText || ''}`.trim())
  }

  const body = await res.json()
  return parseCustomWeatherResponse(body, url)
}

// ---- geocoding (city search) ----

export interface GeocodeResult {
  // Display values straight from Open-Meteo's geocoding response. `label`
  // is the user-friendly composite we build for the location row.
  name: string
  country: string | null
  admin1: string | null
  latitude: number
  longitude: number
  label: string
}

interface OpenMeteoGeocodeResponse {
  results?: {
    name?: string
    country?: string
    admin1?: string
    latitude?: number
    longitude?: number
  }[]
}

// Search Open-Meteo's free geocoding endpoint for a city / place name.
// Returns up to ~10 matches; the user picks one and we store its
// lat/lng + a "Name, Region, Country" label as the location.
export async function geocodeCity(
  query: string,
  signal?: AbortSignal,
): Promise<GeocodeResult[]> {
  const q = query.trim()
  if (!q) return []
  const params = new URLSearchParams({
    name: q,
    count: '10',
    language: 'en',
    format: 'json',
  })
  const url = `https://geocoding-api.open-meteo.com/v1/search?${params.toString()}`
  const res = await tauriFetch(url, {
    method: 'GET',
    headers: { Accept: 'application/json' },
    signal,
  })
  if (!res.ok) {
    throw new Error(`HTTP ${res.status} ${res.statusText || ''}`.trim())
  }
  const body = (await res.json()) as OpenMeteoGeocodeResponse
  const rows = body.results ?? []
  const out: GeocodeResult[] = []
  for (const r of rows) {
    if (
      typeof r.name !== 'string' ||
      typeof r.latitude !== 'number' ||
      typeof r.longitude !== 'number'
    ) {
      continue
    }
    const parts = [r.name, r.admin1, r.country].filter(
      (p): p is string => typeof p === 'string' && p.length > 0,
    )
    out.push({
      name: r.name,
      country: r.country ?? null,
      admin1: r.admin1 ?? null,
      latitude: r.latitude,
      longitude: r.longitude,
      label: parts.join(', '),
    })
  }
  return out
}

// ---- WMO weather-code mapping ----
// Source: https://open-meteo.com/en/docs (WMO Weather interpretation
// codes). Grouped into the visual buckets that matter for a one-glance
// calendar overlay; the label is for the tooltip.

export function weatherIcon(code: number): string {
  if (code === 0) return '☀️'
  if (code === 1 || code === 2) return '🌤️'
  if (code === 3) return '☁️'
  if (code === 45 || code === 48) return '🌫️'
  if (code >= 51 && code <= 57) return '🌦️'
  if (code >= 61 && code <= 67) return '🌧️'
  if (code >= 71 && code <= 77) return '❄️'
  if (code >= 80 && code <= 82) return '🌦️'
  if (code >= 85 && code <= 86) return '🌨️'
  if (code >= 95 && code <= 99) return '⛈️'
  return '·'
}

export function weatherLabel(code: number): string {
  if (code === 0) return 'Clear'
  if (code === 1) return 'Mainly clear'
  if (code === 2) return 'Partly cloudy'
  if (code === 3) return 'Overcast'
  if (code === 45 || code === 48) return 'Fog'
  if (code === 51) return 'Light drizzle'
  if (code === 53) return 'Drizzle'
  if (code === 55) return 'Heavy drizzle'
  if (code === 56 || code === 57) return 'Freezing drizzle'
  if (code === 61) return 'Light rain'
  if (code === 63) return 'Rain'
  if (code === 65) return 'Heavy rain'
  if (code === 66 || code === 67) return 'Freezing rain'
  if (code === 71) return 'Light snow'
  if (code === 73) return 'Snow'
  if (code === 75) return 'Heavy snow'
  if (code === 77) return 'Snow grains'
  if (code === 80) return 'Light showers'
  if (code === 81) return 'Showers'
  if (code === 82) return 'Heavy showers'
  if (code === 85) return 'Light snow showers'
  if (code === 86) return 'Heavy snow showers'
  if (code === 95) return 'Thunderstorm'
  if (code === 96 || code === 99) return 'Thunderstorm with hail'
  return 'Unknown'
}

export function unitSuffix(units: WeatherUnits): string {
  return units === 'imperial' ? '°F' : '°C'
}

export function precipUnitSuffix(units: WeatherUnits): string {
  return units === 'imperial' ? 'in' : 'mm'
}

export function windUnitSuffix(units: WeatherUnits): string {
  return units === 'imperial' ? 'mph' : 'm/s'
}

// Trim noisy trailing zeros: 1.0 -> 1, 0.20 -> 0.2. Imperial rain is
// often hundredths of an inch, metric is usually tenths of a mm.
export function formatPrecip(value: number, units: WeatherUnits): string {
  if (!Number.isFinite(value)) return ''
  const fixed =
    units === 'imperial'
      ? value < 1
        ? value.toFixed(2)
        : value.toFixed(1)
      : value < 10
        ? value.toFixed(1)
        : String(Math.round(value))
  return fixed.includes('.')
    ? fixed.replace(/0+$/, '').replace(/\.$/, '')
    : fixed
}

export function formatWind(value: number): string {
  return Number.isFinite(value) ? String(Math.round(value)) : ''
}

// Compact "5° / 12" pair. Callers append unitSuffix(), producing
// "5° / 12°C" without duplicating the high-side degree sign.
export function formatRange(min: number, max: number): string {
  return `${Math.round(min)}° / ${Math.round(max)}`
}
