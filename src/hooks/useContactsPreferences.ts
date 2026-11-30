import { useCallback, useEffect, useRef, useState } from 'react'
import {
  CONTACTS_PREFERENCES_CHANGED_EVENT,
  clampContactsZoom,
  dispatchContactsPreferencesChanged,
  readBooksSortReverse,
  readContactsActiveSyncMin,
  readContactsBgSyncMin,
  readContactsSortAxis,
  readContactsSortReverse,
  readContactsSwitchFreshMin,
  readContactsZoom,
  readHideGroups,
  writeBooksSortReverse,
  writeContactsActiveSyncMin,
  writeHideGroups,
  writeContactsBgSyncMin,
  writeContactsSortAxis,
  writeContactsSortReverse,
  writeContactsSwitchFreshMin,
  writeContactsZoom,
  type ContactSortAxis,
  type ContactsFocusZone,
} from '../services/contactsPreferences'

export interface ContactsPreferences {
  zoom: { books: number; list: number; detail: number }
  adjustZoom: (zone: ContactsFocusZone, delta: number | 'reset') => void
  activeSyncMin: number
  setActiveSyncMin: (n: number) => void
  bgSyncMin: number
  setBgSyncMin: (n: number) => void
  switchFreshMin: number
  setSwitchFreshMin: (n: number) => void
  booksSortReverse: boolean
  toggleBooksSortReverse: () => void
  contactsSortAxis: ContactSortAxis
  setContactsSortAxis: (axis: ContactSortAxis) => void
  contactsSortReverse: boolean
  toggleContactsSortReverse: () => void
  hideGroups: boolean
  showGroups: boolean
  toggleHideGroups: () => void
  toggleShowGroups: () => void
}

export function useContactsPreferences(): ContactsPreferences {
  const [zoom, setZoom] = useState(() => ({
    books: readContactsZoom('books'),
    list: readContactsZoom('list'),
    detail: readContactsZoom('detail'),
  }))
  const zoomRef = useRef(zoom)
  useEffect(() => {
    zoomRef.current = zoom
  }, [zoom])

  const [activeSyncMin, setActiveSyncMinState] = useState(() =>
    readContactsActiveSyncMin(),
  )
  const [bgSyncMin, setBgSyncMinState] = useState(() =>
    readContactsBgSyncMin(),
  )
  const [switchFreshMin, setSwitchFreshMinState] = useState(() =>
    readContactsSwitchFreshMin(),
  )

  const [booksSortReverse, setBooksSortReverseState] = useState(() =>
    readBooksSortReverse(),
  )
  const booksSortReverseRef = useRef(booksSortReverse)
  useEffect(() => {
    booksSortReverseRef.current = booksSortReverse
  }, [booksSortReverse])

  const [contactsSortAxis, setContactsSortAxisState] = useState(() =>
    readContactsSortAxis(),
  )

  const [contactsSortReverse, setContactsSortReverseState] = useState(() =>
    readContactsSortReverse(),
  )
  const contactsSortReverseRef = useRef(contactsSortReverse)
  useEffect(() => {
    contactsSortReverseRef.current = contactsSortReverse
  }, [contactsSortReverse])

  const [hideGroups, setHideGroupsState] = useState(() => readHideGroups())
  const hideGroupsRef = useRef(hideGroups)
  useEffect(() => {
    hideGroupsRef.current = hideGroups
  }, [hideGroups])

  // Keep this hook instance live with any other instance (or future
  // GlobalSettings) that writes the same keys.
  useEffect(() => {
    const refresh = () => {
      setZoom({
        books: readContactsZoom('books'),
        list: readContactsZoom('list'),
        detail: readContactsZoom('detail'),
      })
      setActiveSyncMinState(readContactsActiveSyncMin())
      setBgSyncMinState(readContactsBgSyncMin())
      setSwitchFreshMinState(readContactsSwitchFreshMin())
      setBooksSortReverseState(readBooksSortReverse())
      setContactsSortAxisState(readContactsSortAxis())
      setContactsSortReverseState(readContactsSortReverse())
      setHideGroupsState(readHideGroups())
    }
    window.addEventListener(CONTACTS_PREFERENCES_CHANGED_EVENT, refresh)
    return () =>
      window.removeEventListener(CONTACTS_PREFERENCES_CHANGED_EVENT, refresh)
  }, [])

  const adjustZoom = useCallback(
    (zone: ContactsFocusZone, delta: number | 'reset') => {
      const next =
        delta === 'reset'
          ? 1
          : clampContactsZoom(zoomRef.current[zone] + delta)
      if (next === zoomRef.current[zone]) return
      writeContactsZoom(zone, next)
      setZoom({ ...zoomRef.current, [zone]: next })
      dispatchContactsPreferencesChanged()
    },
    [],
  )

  const setActiveSyncMin = useCallback((n: number) => {
    writeContactsActiveSyncMin(n)
    setActiveSyncMinState(n)
    dispatchContactsPreferencesChanged()
  }, [])

  const setBgSyncMin = useCallback((n: number) => {
    writeContactsBgSyncMin(n)
    setBgSyncMinState(n)
    dispatchContactsPreferencesChanged()
  }, [])

  const setSwitchFreshMin = useCallback((n: number) => {
    writeContactsSwitchFreshMin(n)
    setSwitchFreshMinState(n)
    dispatchContactsPreferencesChanged()
  }, [])

  const toggleBooksSortReverse = useCallback(() => {
    const next = !booksSortReverseRef.current
    writeBooksSortReverse(next)
    setBooksSortReverseState(next)
    dispatchContactsPreferencesChanged()
  }, [])

  const setContactsSortAxis = useCallback((axis: ContactSortAxis) => {
    writeContactsSortAxis(axis)
    setContactsSortAxisState(axis)
    dispatchContactsPreferencesChanged()
  }, [])

  const toggleContactsSortReverse = useCallback(() => {
    const next = !contactsSortReverseRef.current
    writeContactsSortReverse(next)
    setContactsSortReverseState(next)
    dispatchContactsPreferencesChanged()
  }, [])

  const toggleHideGroups = useCallback(() => {
    const next = !hideGroupsRef.current
    writeHideGroups(next)
    setHideGroupsState(next)
    dispatchContactsPreferencesChanged()
  }, [])

  return {
    zoom,
    adjustZoom,
    activeSyncMin,
    setActiveSyncMin,
    bgSyncMin,
    setBgSyncMin,
    switchFreshMin,
    setSwitchFreshMin,
    booksSortReverse,
    toggleBooksSortReverse,
    contactsSortAxis,
    setContactsSortAxis,
    contactsSortReverse,
    toggleContactsSortReverse,
    hideGroups,
    showGroups: !hideGroups,
    toggleHideGroups,
    toggleShowGroups: toggleHideGroups,
  }
}
