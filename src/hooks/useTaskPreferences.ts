import { useCallback, useEffect, useRef, useState } from 'react'
import { DEFAULT_FILTER, type FilterSpec } from '../services/taskFilter'
import {
  ACTIVE_SYNC_OPTIONS,
  BG_SYNC_OPTIONS,
  SWITCH_FRESH_OPTIONS,
  TASK_PREFERENCES_CHANGED_EVENT,
  type SidebarSortSpec,
  type ZoomZone,
  clampZoom,
  dispatchTaskPreferencesChanged,
  readTaskPreferences,
  writeHideCompleted,
  writeActiveSyncMin,
  writeBgSyncMin,
  writePhonePriority,
  writeShowDeletedLists,
  writeSidebarSort,
  writeSwitchFreshMin,
  writeZoom,
} from '../services/taskPreferences'

export interface UseTaskPreferencesResult {
  // The full filter spec, with search/tags at defaults. MainView should keep
  // its own ephemeral search/tags state and merge the persisted hideCompleted
  // value from here.
  filter: FilterSpec
  setFilter: (next: FilterSpec) => void
  toggleHideCompleted: () => void
  phonePriority: boolean
  setPhonePriority: (value: boolean) => void
  togglePhonePriority: () => void
  sidebarSort: SidebarSortSpec
  sidebarSortRef: React.MutableRefObject<SidebarSortSpec>
  setSidebarSort: (next: SidebarSortSpec) => void
  showDeletedLists: boolean
  setShowDeletedLists: (value: boolean) => void
  toggleShowDeletedLists: () => void
  zoom: Record<ZoomZone, number>
  adjustZoom: (zone: ZoomZone, delta: number | 'reset') => void
  activeSyncMin: number
  setActiveSyncMin: (n: number) => void
  activeSyncOptions: readonly number[]
  bgSyncMin: number
  setBgSyncMin: (n: number) => void
  bgSyncOptions: readonly number[]
  switchFreshMin: number
  setSwitchFreshMin: (n: number) => void
  switchFreshOptions: readonly number[]
}

export function useTaskPreferences(): UseTaskPreferencesResult {
  const [prefs] = useState(readTaskPreferences)

  const [filter, setFilterState] = useState<FilterSpec>(() => prefs.filter)
  const setFilter = useCallback((next: FilterSpec) => {
    const persisted = { ...DEFAULT_FILTER, hideCompleted: next.hideCompleted }
    writeHideCompleted(persisted.hideCompleted)
    dispatchTaskPreferencesChanged()
    setFilterState(persisted)
  }, [])
  const toggleHideCompleted = useCallback(() => {
    const next = { ...filter, hideCompleted: !filter.hideCompleted }
    setFilter(next)
  }, [filter, setFilter])

  const [phonePriority, setPhonePriorityState] = useState(() => prefs.phonePriority)
  const setPhonePriority = useCallback((value: boolean) => {
    writePhonePriority(value)
    dispatchTaskPreferencesChanged()
    setPhonePriorityState(value)
  }, [])
  const togglePhonePriority = useCallback(() => {
    setPhonePriority(!phonePriority)
  }, [phonePriority, setPhonePriority])

  const [sidebarSort, setSidebarSortState] = useState<SidebarSortSpec>(
    () => prefs.sidebarSort,
  )
  const sidebarSortRef = useRef(sidebarSort)
  const setSidebarSort = useCallback((next: SidebarSortSpec) => {
    writeSidebarSort(next)
    sidebarSortRef.current = next
    dispatchTaskPreferencesChanged()
    setSidebarSortState(next)
  }, [])

  const [showDeletedLists, setShowDeletedListsState] = useState(
    () => prefs.showDeletedLists,
  )
  const setShowDeletedLists = useCallback((value: boolean) => {
    writeShowDeletedLists(value)
    dispatchTaskPreferencesChanged()
    setShowDeletedListsState(value)
  }, [])
  const toggleShowDeletedLists = useCallback(() => {
    setShowDeletedLists(!showDeletedLists)
  }, [showDeletedLists, setShowDeletedLists])

  const [zoom, setZoom] = useState<Record<ZoomZone, number>>(() => prefs.zoom)
  const zoomRef = useRef(zoom)
  useEffect(() => {
    zoomRef.current = zoom
  }, [zoom])
  const adjustZoom = useCallback(
    (zone: ZoomZone, delta: number | 'reset') => {
      const cur = zoomRef.current
      const next = delta === 'reset' ? 1 : clampZoom(cur[zone] + delta)
      if (next === cur[zone]) return
      writeZoom(zone, next)
      dispatchTaskPreferencesChanged()
      const updated = { ...cur, [zone]: next }
      setZoom(updated)
      zoomRef.current = updated
    },
    [],
  )

  const [activeSyncMin, setActiveSyncMinState] = useState(() => prefs.activeSyncMin)
  const setActiveSyncMin = useCallback((n: number) => {
    writeActiveSyncMin(n)
    dispatchTaskPreferencesChanged()
    setActiveSyncMinState(n)
  }, [])

  const [bgSyncMin, setBgSyncMinState] = useState(() => prefs.bgSyncMin)
  const setBgSyncMin = useCallback((n: number) => {
    writeBgSyncMin(n)
    dispatchTaskPreferencesChanged()
    setBgSyncMinState(n)
  }, [])

  const [switchFreshMin, setSwitchFreshMinState] = useState(
    () => prefs.switchFreshMin,
  )
  const setSwitchFreshMin = useCallback((n: number) => {
    writeSwitchFreshMin(n)
    dispatchTaskPreferencesChanged()
    setSwitchFreshMinState(n)
  }, [])

  useEffect(() => {
    const refresh = () => {
      const next = readTaskPreferences()
      setFilterState((prev) => ({
        ...prev,
        hideCompleted: next.filter.hideCompleted,
      }))
      setPhonePriorityState(next.phonePriority)
      sidebarSortRef.current = next.sidebarSort
      setSidebarSortState(next.sidebarSort)
      setShowDeletedListsState(next.showDeletedLists)
      setZoom(next.zoom)
      zoomRef.current = next.zoom
      setActiveSyncMinState(next.activeSyncMin)
      setBgSyncMinState(next.bgSyncMin)
      setSwitchFreshMinState(next.switchFreshMin)
    }
    window.addEventListener(TASK_PREFERENCES_CHANGED_EVENT, refresh)
    return () =>
      window.removeEventListener(TASK_PREFERENCES_CHANGED_EVENT, refresh)
  }, [])

  return {
    filter,
    setFilter,
    toggleHideCompleted,
    phonePriority,
    setPhonePriority,
    togglePhonePriority,
    sidebarSort,
    sidebarSortRef,
    setSidebarSort,
    showDeletedLists,
    setShowDeletedLists,
    toggleShowDeletedLists,
    zoom,
    adjustZoom,
    activeSyncMin,
    setActiveSyncMin,
    activeSyncOptions: ACTIVE_SYNC_OPTIONS,
    bgSyncMin,
    setBgSyncMin,
    bgSyncOptions: BG_SYNC_OPTIONS,
    switchFreshMin,
    setSwitchFreshMin,
    switchFreshOptions: SWITCH_FRESH_OPTIONS,
  }
}
