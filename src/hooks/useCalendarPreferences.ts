import { useCallback, useEffect, useState } from 'react'
import {
  CALENDAR_PREFERENCES_CHANGED_EVENT,
  HOUR_PX_DEFAULT,
  HOUR_PX_MAX,
  HOUR_PX_MIN,
  MAX_END_H,
  ZOOM_DEFAULT,
  ZOOM_MAX,
  ZOOM_MIN,
  dispatchCalendarPreferencesChanged,
  isCalendarPreferenceKey,
  readCalHourPx,
  readCalMainZoom,
  readCalSidebarZoom,
  readCalSort,
  readCalSortReverse,
  readDayWindow,
  readDayWindowOn,
  readHiddenBdayCategories,
  readShowBirthdays,
  readShowTasks,
  readShowWeekNum,
  readWeatherBackgroundPref,
  readWeatherArchivePref,
  readWeatherCustomEmbedUrlPref,
  readWeatherCustomUrlPref,
  readWeatherExternalPanelPref,
  readWeatherLocationPref,
  readWeatherPastDaysPref,
  readWeatherProviderPref,
  readWeatherRefreshMinPref,
  readWeatherToolbarIconPref,
  readWeatherUnitsPref,
  readWeatherYrPlacePref,
  readWeekendWindow,
  readWeekendWindowOn,
  writeCalHourPx,
  writeCalMainZoom,
  writeCalSidebarZoom,
  writeCalSort,
  writeCalSortReverse,
  writeDayWindow,
  writeDayWindowOn,
  writeHiddenBdayCategories,
  writeShowBirthdays,
  writeShowTasks,
  writeShowWeekNum,
  writeWeatherBackgroundPref,
  writeWeatherArchivePref,
  writeWeatherCustomEmbedUrlPref,
  writeWeatherCustomUrlPref,
  writeWeatherExternalPanelPref,
  writeWeatherLocationPref,
  writeWeatherPastDaysPref,
  writeWeatherProviderPref,
  writeWeatherRefreshMinPref,
  writeWeatherToolbarIconPref,
  writeWeatherUnitsPref,
  writeWeatherYrPlacePref,
  writeWeekendWindow,
  writeWeekendWindowOn,
  type CalSort,
  type DayWindow,
} from '../services/calendarPreferences'
import type {
  WeatherExternalPanel,
  WeatherLocation,
  WeatherProvider,
  WeatherUnits,
} from '../services/weather'

export interface CalendarPreferences {
  showWeekNum: boolean
  toggleShowWeekNum: () => void
  showTasks: boolean
  toggleShowTasks: () => void
  showBirthdays: boolean
  toggleShowBirthdays: () => void
  hiddenBdayCategories: Set<string>
  toggleBdayCategory: (cat: string) => void
  weatherLocation: WeatherLocation | null
  setWeatherLocation: (loc: WeatherLocation | null) => void
  weatherUnits: WeatherUnits
  setWeatherUnits: (u: WeatherUnits) => void
  weatherRefreshMin: number
  setWeatherRefreshMin: (min: number) => void
  weatherPastDays: number
  setWeatherPastDays: (days: number) => void
  weatherProvider: WeatherProvider
  setWeatherProvider: (v: WeatherProvider) => void
  weatherCustomUrl: string
  setWeatherCustomUrl: (v: string) => void
  weatherExternalPanel: WeatherExternalPanel
  setWeatherExternalPanel: (v: WeatherExternalPanel) => void
  weatherYrPlace: string
  setWeatherYrPlace: (v: string) => void
  weatherCustomEmbedUrl: string
  setWeatherCustomEmbedUrl: (v: string) => void
  weatherBackground: boolean
  setWeatherBackground: (v: boolean) => void
  weatherToolbarIcon: boolean
  setWeatherToolbarIcon: (v: boolean) => void
  weatherArchive: boolean
  setWeatherArchive: (v: boolean) => void
  calMainZoom: number
  adjustCalMainZoom: (delta: number | 'reset') => void
  calSidebarZoom: number
  adjustCalSidebarZoom: (delta: number | 'reset') => void
  calHourPx: number
  adjustCalHourPx: (delta: number | 'reset') => void
  calSort: CalSort
  setCalSort: (v: CalSort) => void
  calSortReverse: boolean
  toggleCalSortReverse: () => void
  dayWindowOn: boolean
  toggleDayWindow: () => void
  dayWindow: DayWindow
  setDayWindow: (v: DayWindow) => void
  weekendWindowOn: boolean
  toggleWeekendWindow: () => void
  weekendWindow: DayWindow
  setWeekendWindow: (v: DayWindow) => void
}

export function useCalendarPreferences(): CalendarPreferences {
  const [showWeekNum, setShowWeekNum] = useState(readShowWeekNum)
  const [showTasks, setShowTasks] = useState(readShowTasks)
  const [showBirthdays, setShowBirthdays] = useState(readShowBirthdays)
  const [hiddenBdayCategories, setHiddenBdayCategories] = useState(
    readHiddenBdayCategories,
  )
  const [weatherLocation, setWeatherLocationState] = useState(
    readWeatherLocationPref,
  )
  const [weatherUnits, setWeatherUnitsState] = useState(readWeatherUnitsPref)
  const [weatherRefreshMin, setWeatherRefreshMinState] = useState(
    readWeatherRefreshMinPref,
  )
  const [weatherPastDays, setWeatherPastDaysState] = useState(
    readWeatherPastDaysPref,
  )
  const [weatherProvider, setWeatherProviderState] = useState(
    readWeatherProviderPref,
  )
  const [weatherCustomUrl, setWeatherCustomUrlState] = useState(
    readWeatherCustomUrlPref,
  )
  const [weatherExternalPanel, setWeatherExternalPanelState] = useState(
    readWeatherExternalPanelPref,
  )
  const [weatherYrPlace, setWeatherYrPlaceState] = useState(
    readWeatherYrPlacePref,
  )
  const [weatherCustomEmbedUrl, setWeatherCustomEmbedUrlState] = useState(
    readWeatherCustomEmbedUrlPref,
  )
  const [weatherBackground, setWeatherBackgroundState] = useState(
    readWeatherBackgroundPref,
  )
  const [weatherToolbarIcon, setWeatherToolbarIconState] = useState(
    readWeatherToolbarIconPref,
  )
  const [weatherArchive, setWeatherArchiveState] = useState(
    readWeatherArchivePref,
  )
  const [calMainZoom, setCalMainZoom] = useState(readCalMainZoom)
  const [calSidebarZoom, setCalSidebarZoom] = useState(readCalSidebarZoom)
  const [calHourPx, setCalHourPx] = useState(readCalHourPx)
  const [calSort, setCalSort] = useState(readCalSort)
  const [calSortReverse, setCalSortReverse] = useState(readCalSortReverse)
  const [dayWindowOn, setDayWindowOn] = useState(readDayWindowOn)
  const [dayWindow, setDayWindowState] = useState(readDayWindow)
  const [weekendWindowOn, setWeekendWindowOn] = useState(readWeekendWindowOn)
  const [weekendWindow, setWeekendWindowState] = useState(readWeekendWindow)

  // Keep this hook instance live with any other instance (or future
  // GlobalSettings) that writes the same keys. Writers persist and
  // dispatch; this listener re-reads from storage/calMemory so state
  // always reflects the latest persisted value without writing inside
  // React state updaters.
  useEffect(() => {
    const refresh = (e: Event) => {
      const key = (e as CustomEvent<{ key?: string }>).detail?.key
      if (key === undefined) {
        setShowWeekNum(readShowWeekNum())
        setShowTasks(readShowTasks())
        setShowBirthdays(readShowBirthdays())
        setHiddenBdayCategories(readHiddenBdayCategories())
        setWeatherLocationState(readWeatherLocationPref())
        setWeatherUnitsState(readWeatherUnitsPref())
        setWeatherRefreshMinState(readWeatherRefreshMinPref())
        setWeatherPastDaysState(readWeatherPastDaysPref())
        setWeatherProviderState(readWeatherProviderPref())
        setWeatherCustomUrlState(readWeatherCustomUrlPref())
        setWeatherExternalPanelState(readWeatherExternalPanelPref())
        setWeatherYrPlaceState(readWeatherYrPlacePref())
        setWeatherCustomEmbedUrlState(readWeatherCustomEmbedUrlPref())
        setWeatherBackgroundState(readWeatherBackgroundPref())
        setWeatherToolbarIconState(readWeatherToolbarIconPref())
        setWeatherArchiveState(readWeatherArchivePref())
        setCalMainZoom(readCalMainZoom())
        setCalSidebarZoom(readCalSidebarZoom())
        setCalHourPx(readCalHourPx())
        setCalSort(readCalSort())
        setCalSortReverse(readCalSortReverse())
        setDayWindowOn(readDayWindowOn())
        setDayWindowState(readDayWindow())
        setWeekendWindowOn(readWeekendWindowOn())
        setWeekendWindowState(readWeekendWindow())
        return
      }
      switch (key) {
        case 'cal.weekNumbers':
          setShowWeekNum(readShowWeekNum())
          break
        case 'cal.showTasks':
          setShowTasks(readShowTasks())
          break
        case 'cal.showBirthdays':
          setShowBirthdays(readShowBirthdays())
          break
        case 'cal.hiddenBdayCategories':
          setHiddenBdayCategories(readHiddenBdayCategories())
          break
        case 'ete-sthetic.cal.weather.location':
          setWeatherLocationState(readWeatherLocationPref())
          break
        case 'ete-sthetic.cal.weather.units':
          setWeatherUnitsState(readWeatherUnitsPref())
          break
        case 'ete-sthetic.cal.weather.refreshMin':
          setWeatherRefreshMinState(readWeatherRefreshMinPref())
          break
        case 'ete-sthetic.cal.weather.pastDays':
          setWeatherPastDaysState(readWeatherPastDaysPref())
          break
        case 'ete-sthetic.cal.weather.provider':
          setWeatherProviderState(readWeatherProviderPref())
          break
        case 'ete-sthetic.cal.weather.customUrl':
          setWeatherCustomUrlState(readWeatherCustomUrlPref())
          break
        case 'ete-sthetic.cal.weather.externalPanel':
          setWeatherExternalPanelState(readWeatherExternalPanelPref())
          break
        case 'ete-sthetic.cal.weather.yrPlace':
          setWeatherYrPlaceState(readWeatherYrPlacePref())
          break
        case 'ete-sthetic.cal.weather.customEmbedUrl':
          setWeatherCustomEmbedUrlState(readWeatherCustomEmbedUrlPref())
          break
        case 'ete-sthetic.cal.weather.background':
          setWeatherBackgroundState(readWeatherBackgroundPref())
          break
        case 'ete-sthetic.cal.weather.toolbarIcon':
          setWeatherToolbarIconState(readWeatherToolbarIconPref())
          break
        case 'ete-sthetic.cal.weather.archive':
          setWeatherArchiveState(readWeatherArchivePref())
          break
        case 'cal.mainZoom':
          setCalMainZoom(readCalMainZoom())
          break
        case 'cal.sidebarZoom':
          setCalSidebarZoom(readCalSidebarZoom())
          break
        case 'cal.hourPx':
          setCalHourPx(readCalHourPx())
          break
        case 'cal.sort':
          setCalSort(readCalSort())
          break
        case 'cal.sortReverse':
          setCalSortReverse(readCalSortReverse())
          break
        case 'cal.dayWindowOn':
          setDayWindowOn(readDayWindowOn())
          break
        case 'cal.dayWindow':
          setDayWindowState(readDayWindow())
          break
        case 'cal.weekendWindowOn':
          setWeekendWindowOn(readWeekendWindowOn())
          break
        case 'cal.weekendWindow':
          setWeekendWindowState(readWeekendWindow())
          break
      }
    }
    window.addEventListener(CALENDAR_PREFERENCES_CHANGED_EVENT, refresh)
    return () =>
      window.removeEventListener(CALENDAR_PREFERENCES_CHANGED_EVENT, refresh)
  }, [])

  // Cross-tab sync: when localStorage changes in another window, re-dispatch
  // locally so every hook instance refreshes the affected key.
  useEffect(() => {
    const onStorage = (e: StorageEvent) => {
      if (e.key && isCalendarPreferenceKey(e.key)) {
        dispatchCalendarPreferencesChanged(e.key)
      }
    }
    window.addEventListener('storage', onStorage)
    return () => window.removeEventListener('storage', onStorage)
  }, [])

  const toggleShowWeekNum = useCallback(() => {
    const next = !showWeekNum
    writeShowWeekNum(next)
  }, [showWeekNum])

  const toggleShowTasks = useCallback(() => {
    const next = !showTasks
    writeShowTasks(next)
  }, [showTasks])

  const toggleShowBirthdays = useCallback(() => {
    const next = !showBirthdays
    writeShowBirthdays(next)
  }, [showBirthdays])

  const toggleBdayCategory = useCallback(
    (cat: string) => {
      const next = new Set(hiddenBdayCategories)
      if (next.has(cat)) next.delete(cat)
      else next.add(cat)
      writeHiddenBdayCategories(next)
    },
    [hiddenBdayCategories],
  )

  const setWeatherLocation = useCallback((loc: WeatherLocation | null) => {
    writeWeatherLocationPref(loc)
  }, [])

  const setWeatherUnits = useCallback((u: WeatherUnits) => {
    writeWeatherUnitsPref(u)
  }, [])

  const setWeatherRefreshMin = useCallback((min: number) => {
    writeWeatherRefreshMinPref(min)
  }, [])

  const setWeatherPastDays = useCallback((days: number) => {
    writeWeatherPastDaysPref(days)
  }, [])

  const setWeatherProvider = useCallback((v: WeatherProvider) => {
    writeWeatherProviderPref(v)
  }, [])

  const setWeatherCustomUrl = useCallback((v: string) => {
    writeWeatherCustomUrlPref(v)
  }, [])

  const setWeatherExternalPanel = useCallback((v: WeatherExternalPanel) => {
    writeWeatherExternalPanelPref(v)
  }, [])

  const setWeatherYrPlace = useCallback((v: string) => {
    writeWeatherYrPlacePref(v)
  }, [])

  const setWeatherCustomEmbedUrl = useCallback((v: string) => {
    writeWeatherCustomEmbedUrlPref(v)
  }, [])

  const setWeatherBackground = useCallback((v: boolean) => {
    writeWeatherBackgroundPref(v)
  }, [])

  const setWeatherToolbarIcon = useCallback((v: boolean) => {
    writeWeatherToolbarIconPref(v)
  }, [])

  const setWeatherArchive = useCallback((v: boolean) => {
    writeWeatherArchivePref(v)
  }, [])

  const adjustCalMainZoom = useCallback(
    (delta: number | 'reset') => {
      const next =
        delta === 'reset'
          ? ZOOM_DEFAULT
          : Math.max(
              ZOOM_MIN,
              Math.min(ZOOM_MAX, +(calMainZoom + delta).toFixed(2)),
            )
      if (next === calMainZoom) return
      writeCalMainZoom(next)
    },
    [calMainZoom],
  )

  const adjustCalSidebarZoom = useCallback(
    (delta: number | 'reset') => {
      const next =
        delta === 'reset'
          ? ZOOM_DEFAULT
          : Math.max(
              ZOOM_MIN,
              Math.min(ZOOM_MAX, +(calSidebarZoom + delta).toFixed(2)),
            )
      if (next === calSidebarZoom) return
      writeCalSidebarZoom(next)
    },
    [calSidebarZoom],
  )

  const adjustCalHourPx = useCallback(
    (delta: number | 'reset') => {
      const next =
        delta === 'reset'
          ? HOUR_PX_DEFAULT
          : Math.max(HOUR_PX_MIN, Math.min(HOUR_PX_MAX, calHourPx + delta))
      if (next === calHourPx) return
      writeCalHourPx(next)
    },
    [calHourPx],
  )

  const setCalSortValue = useCallback((v: CalSort) => {
    writeCalSort(v)
  }, [])

  const toggleCalSortReverse = useCallback(() => {
    writeCalSortReverse(!calSortReverse)
  }, [calSortReverse])

  const toggleDayWindow = useCallback(() => {
    writeDayWindowOn(!dayWindowOn)
  }, [dayWindowOn])

  const setDayWindow = useCallback((v: DayWindow) => {
    // Enforce the same clamping the popover relies on: start within
    // 00–23, end strictly after start and at most MAX_END_H.
    const startH = Math.max(0, Math.min(23, v.startH))
    const endH = Math.max(startH + 1, Math.min(MAX_END_H, v.endH))
    writeDayWindow({ startH, endH })
  }, [])

  const toggleWeekendWindow = useCallback(() => {
    writeWeekendWindowOn(!weekendWindowOn)
  }, [weekendWindowOn])

  const setWeekendWindow = useCallback((v: DayWindow) => {
    const startH = Math.max(0, Math.min(23, v.startH))
    const endH = Math.max(startH + 1, Math.min(MAX_END_H, v.endH))
    writeWeekendWindow({ startH, endH })
  }, [])

  return {
    showWeekNum,
    toggleShowWeekNum,
    showTasks,
    toggleShowTasks,
    showBirthdays,
    toggleShowBirthdays,
    hiddenBdayCategories,
    toggleBdayCategory,
    weatherLocation,
    setWeatherLocation,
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
    setCalSort: setCalSortValue,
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
  }
}
