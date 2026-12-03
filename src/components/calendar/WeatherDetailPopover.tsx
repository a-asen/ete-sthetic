import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import {
  THEME_CHANGED_EVENT,
  readStoredTheme,
  type Theme,
} from '../../services/theme'
import { openExternal } from '../../services/social'
import {
  buildYrForecastUrl,
  buildYrTableUrl,
  expandCustomWeatherUrl,
  formatPrecip,
  formatRange,
  formatWind,
  isStaticWeatherUrl,
  parseYrPlaceId,
  precipUnitSuffix,
  unitSuffix,
  weatherIcon,
  weatherLabel,
  windUnitSuffix,
  type DailyForecast,
  type HourlyForecast,
  type WeatherExternalPanel,
  type WeatherLocation,
  type WeatherUnits,
} from '../../services/weather'
import { dayKey } from '../../services/caldate'

export interface WeatherDetailAnchor {
  x: number
  y: number
}

interface Props {
  day: Date
  daily: DailyForecast | null
  hourly: HourlyForecast[]
  units: WeatherUnits
  location: WeatherLocation | null
  externalPanel: WeatherExternalPanel
  yrPlace: string
  customEmbedUrl: string
  anchor: WeatherDetailAnchor
  onClose: () => void
  // Force the initial tab (e.g. "Yr.no" when opened from a context menu).
  // Falls back to the first available tab if it isn't present.
  initialTab?: WeatherExternalPanel
}

const TAB_LABELS: Record<WeatherExternalPanel, string> = {
  none: 'Hourly',
  yr: 'Yr.no',
  custom: 'Custom',
}

export function WeatherDetailPopover({
  day,
  daily,
  hourly,
  units,
  location,
  externalPanel,
  yrPlace,
  customEmbedUrl,
  anchor,
  onClose,
  initialTab,
}: Props) {
  const ref = useRef<HTMLDivElement>(null)
  const [pos, setPos] = useState({ left: anchor.x, top: anchor.y })
  const [activeTabState, setActiveTab] = useState<WeatherExternalPanel>(
    initialTab ?? (location ? 'none' : externalPanel),
  )
  const [theme, setTheme] = useState<Theme>(readStoredTheme())

  useLayoutEffect(() => {
    const el = ref.current
    if (!el) return
    const r = el.getBoundingClientRect()
    setPos({
      left: Math.max(8, Math.min(anchor.x, window.innerWidth - r.width - 8)),
      top: Math.max(8, Math.min(anchor.y, window.innerHeight - r.height - 8)),
    })
  }, [anchor.x, anchor.y])

  useEffect(() => {
    const onTheme = () => setTheme(readStoredTheme())
    window.addEventListener(THEME_CHANGED_EVENT, onTheme)
    return () => window.removeEventListener(THEME_CHANGED_EVENT, onTheme)
  }, [])

  useEffect(() => {
    const h = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault()
        onClose()
      }
    }
    window.addEventListener('keydown', h)
    return () => window.removeEventListener('keydown', h)
  }, [onClose])

  const k = dayKey(day)
  const dayHourly = hourly.filter((h) => h.dayKey === k)
  const hasNative = location !== null && daily !== null
  const hasExternal = externalPanel !== 'none'

  const tabs: WeatherExternalPanel[] = hasNative
    ? hasExternal
      ? ['none', externalPanel]
      : ['none']
    : hasExternal
      ? [externalPanel]
      : []

  // The stored tab may not exist for the selected day (e.g. a day outside
  // the forecast has no native data). Fall back to the first available tab
  // instead of rendering a blank body.
  const activeTab: WeatherExternalPanel = tabs.includes(activeTabState)
    ? activeTabState
    : (tabs[0] ?? 'none')

  const yrId = parseYrPlaceId(yrPlace)
  const yrTableUrl = yrId ? buildYrTableUrl(yrId, theme === 'dark') : ''
  const yrForecastUrl = yrId ? buildYrForecastUrl(yrId) : ''

  const customUrl = (() => {
    if (externalPanel !== 'custom' || !customEmbedUrl.trim()) return ''
    if (location) {
      return (
        expandCustomWeatherUrl(customEmbedUrl, {
          lat: location.latitude,
          lon: location.longitude,
          label: location.label,
          units,
          theme,
          day: k,
        }) ?? ''
      )
    }
    const raw = customEmbedUrl.trim()
    // Without a native location there is nothing to expand, so only a
    // complete static URL is allowed (no unresolved {placeholders}).
    return isStaticWeatherUrl(raw) ? raw : ''
  })()

  const renderExternal = () => {
    if (externalPanel === 'yr') {
      if (!yrTableUrl) {
        return (
          <div className="px-3 py-4 text-xs text-text-faint">
            Paste a Yr place ID or URL in Settings › Weather to show the
            embedded table.
          </div>
        )
      }
      return (
        <div className="flex flex-col gap-2 p-2">
          <div className="flex items-center justify-between gap-2">
            <span className="text-[11px] text-text-faint">Yr.no 8-day table</span>
            <button
              type="button"
              onClick={() => openExternal(yrForecastUrl || yrTableUrl)}
              className="text-[11px] text-text-muted underline hover:text-text"
            >
              Open full forecast
            </button>
          </div>
          <iframe
            src={yrTableUrl}
            title="Yr.no weather table"
            sandbox="allow-scripts allow-same-origin allow-popups"
            className="w-full rounded-md border border-border bg-surface"
            style={{ height: 506 }}
          />
        </div>
      )
    }

    if (externalPanel === 'custom') {
      if (!customUrl) {
        return (
          <div className="px-3 py-4 text-xs text-text-faint">
            Add a safe https:// embed URL in Settings › Weather to show the
            external panel.
          </div>
        )
      }
      return (
        <div className="flex flex-col gap-2 p-2">
          <div className="flex items-center justify-between gap-2">
            <span className="text-[11px] text-text-faint">Custom panel</span>
            <button
              type="button"
              onClick={() => openExternal(customUrl)}
              className="text-[11px] text-text-muted underline hover:text-text"
            >
              Open externally
            </button>
          </div>
          <iframe
            src={customUrl}
            title="Custom weather panel"
            sandbox="allow-scripts allow-same-origin allow-popups"
            className="w-full rounded-md border border-border bg-surface"
            style={{ height: 506 }}
          />
        </div>
      )
    }

    return null
  }

  return (
    <div
      className="fixed inset-0 z-50"
      onClick={onClose}
      role="presentation"
    >
      <div
        ref={ref}
        role="dialog"
        aria-label={`Weather for ${day.toLocaleDateString()}`}
        onClick={(e) => e.stopPropagation()}
        style={{ left: pos.left, top: pos.top }}
        className="absolute flex max-h-[80vh] w-[min(92vw,720px)] flex-col rounded-lg border border-border bg-surface shadow-xl"
      >
        <div className="flex items-center justify-between border-b border-border px-3 py-2">
          <div className="flex items-center gap-2">
            <span className="text-xs font-semibold text-text">
              {day.toLocaleDateString([], {
                weekday: 'long',
                day: 'numeric',
                month: 'long',
              })}
            </span>
            {daily && (
              <span
                className="flex items-center gap-1 text-xs text-text-muted"
                title={`${weatherLabel(daily.code)} · ${formatRange(daily.tempMin, daily.tempMax)}${unitSuffix(units)}`}
              >
                <span aria-hidden>{weatherIcon(daily.code)}</span>
                <span className="tabular-nums">
                  {formatRange(daily.tempMin, daily.tempMax)}
                  {unitSuffix(units)}
                </span>
              </span>
            )}
          </div>
          <button
            onClick={onClose}
            className="rounded p-0.5 text-text-faint hover:text-text"
            aria-label="Close"
          >
            ✕
          </button>
        </div>

        {tabs.length > 1 && (
          <div className="flex border-b border-border">
            {tabs.map((tab) => (
              <button
                key={tab}
                type="button"
                onClick={() => setActiveTab(tab)}
                className={`flex-1 px-3 py-1.5 text-xs font-medium transition-colors ${
                  activeTab === tab
                    ? 'border-b-2 border-accent text-accent'
                    : 'text-text-muted hover:text-text'
                }`}
              >
                {TAB_LABELS[tab]}
              </button>
            ))}
          </div>
        )}

        <div className="min-h-0 flex-1 overflow-y-auto">
          {(activeTab === 'none' || tabs.length === 0) && hasNative && (
            <div className="p-2">
              {dayHourly.length === 0 ? (
                <div className="px-2 py-4 text-xs text-text-faint">
                  No hourly forecast for this day.
                </div>
              ) : (
                <div className="grid grid-cols-3 gap-1 sm:grid-cols-4">
                  {dayHourly.map((h) => (
                    <div
                      key={h.key}
                      className="flex flex-col items-center rounded-md border border-border p-1.5 text-xs"
                    >
                      <span className="text-[10px] text-text-faint">
                        {String(h.hour).padStart(2, '0')}:00
                      </span>
                      <span className="text-base leading-none" aria-hidden>
                        {weatherIcon(h.code)}
                      </span>
                      <span
                        className="text-[11px] text-text-muted"
                        title={weatherLabel(h.code)}
                      >
                        {weatherLabel(h.code)}
                      </span>
                      <span className="text-xs font-medium tabular-nums text-text">
                        {Math.round(h.temp)}{unitSuffix(units)}
                      </span>
                      {(h.precip !== undefined || h.wind !== undefined) && (
                        <span className="flex items-center gap-1 text-[10px] text-text-faint">
                          {h.precip !== undefined && (
                            <span>
                              💧{formatPrecip(h.precip, units)}
                              {precipUnitSuffix(units)}
                            </span>
                          )}
                          {h.wind !== undefined && (
                            <span>
                              🌬{formatWind(h.wind)}
                              {windUnitSuffix(units)}
                            </span>
                          )}
                        </span>
                      )}
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}

          {activeTab !== 'none' && renderExternal()}

          {tabs.length === 0 && (
            <div className="px-3 py-4 text-xs text-text-faint">
              {location
                ? 'No forecast is available for this day.'
                : 'No weather source configured. Set a location in Settings › Weather to see a forecast.'}
            </div>
          )}
        </div>
      </div>
    </div>
  )
}
