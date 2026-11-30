// Contacts view preferences: reusable read/write helpers and a shared
// change event so multiple hook instances (ContactsView, future
// GlobalSettings, popouts) stay live without prop drilling.

export type ContactsFocusZone = 'books' | 'list' | 'detail'

export const CONTACTS_FOCUS_ZONES: ContactsFocusZone[] = [
  'books',
  'list',
  'detail',
]

export type ContactSortAxis =
  | 'fn'
  | 'given'
  | 'family'
  | 'modified'
  | 'added'

export const CONTACTS_SORT_AXES: ContactSortAxis[] = [
  'fn',
  'given',
  'family',
  'modified',
  'added',
]

// ---- zoom ----

export const CONTACTS_ZOOM_MIN = 0.6
export const CONTACTS_ZOOM_MAX = 2
export const CONTACTS_ZOOM_STEP = 0.1

const ZOOM_KEY: Record<ContactsFocusZone, string> = {
  books: 'ete-sthetic.contacts.zoom.books',
  list: 'ete-sthetic.contacts.zoom.list',
  detail: 'ete-sthetic.contacts.zoom.detail',
}

export function clampContactsZoom(n: number): number {
  if (!Number.isFinite(n)) return 1
  return Math.max(
    CONTACTS_ZOOM_MIN,
    Math.min(
      CONTACTS_ZOOM_MAX,
      Math.round(n * 100) / 100,
    ),
  )
}

export function readContactsZoom(zone: ContactsFocusZone): number {
  try {
    const raw = localStorage.getItem(ZOOM_KEY[zone])
    if (raw == null) return 1
    return clampContactsZoom(Number(raw))
  } catch {
    return 1
  }
}

export function writeContactsZoom(
  zone: ContactsFocusZone,
  value: number,
): void {
  try {
    localStorage.setItem(ZOOM_KEY[zone], String(clampContactsZoom(value)))
  } catch {
    // not fatal
  }
}

// ---- adaptive sync cadence ----

export const CONTACTS_ACTIVE_SYNC_KEY = 'ete-sthetic.contacts.activeSyncMin'
export const CONTACTS_BG_SYNC_KEY = 'ete-sthetic.contacts.bgSyncMin'
export const CONTACTS_SWITCH_FRESH_KEY =
  'ete-sthetic.contacts.switchFreshMin'

export const CONTACTS_ACTIVE_SYNC_OPTIONS = [0, 1, 5, 15, 30, 60] as const
export const CONTACTS_BG_SYNC_OPTIONS = [0, 30, 60, 240, 720, 1440] as const
export const CONTACTS_SWITCH_FRESH_OPTIONS = [0, 15, 30, 60, 240] as const

export const CONTACTS_DEFAULT_ACTIVE_SYNC_MIN = 5
export const CONTACTS_DEFAULT_BG_SYNC_MIN = 240
export const CONTACTS_DEFAULT_SWITCH_FRESH_MIN = 60

function readIntPref(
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

function writeIntPref(key: string, n: number): void {
  try {
    localStorage.setItem(key, String(n))
  } catch {
    // not fatal
  }
}

export function readContactsActiveSyncMin(): number {
  return readIntPref(
    CONTACTS_ACTIVE_SYNC_KEY,
    CONTACTS_ACTIVE_SYNC_OPTIONS,
    CONTACTS_DEFAULT_ACTIVE_SYNC_MIN,
  )
}

export function writeContactsActiveSyncMin(n: number): void {
  writeIntPref(CONTACTS_ACTIVE_SYNC_KEY, n)
}

export function readContactsBgSyncMin(): number {
  return readIntPref(
    CONTACTS_BG_SYNC_KEY,
    CONTACTS_BG_SYNC_OPTIONS,
    CONTACTS_DEFAULT_BG_SYNC_MIN,
  )
}

export function writeContactsBgSyncMin(n: number): void {
  writeIntPref(CONTACTS_BG_SYNC_KEY, n)
}

export function readContactsSwitchFreshMin(): number {
  return readIntPref(
    CONTACTS_SWITCH_FRESH_KEY,
    CONTACTS_SWITCH_FRESH_OPTIONS,
    CONTACTS_DEFAULT_SWITCH_FRESH_MIN,
  )
}

export function writeContactsSwitchFreshMin(n: number): void {
  writeIntPref(CONTACTS_SWITCH_FRESH_KEY, n)
}

// ---- sort + groups ----

export const CONTACTS_BOOKS_SORT_REV_KEY =
  'ete-sthetic.contacts.booksSort.reverse'
export const CONTACTS_SORT_AXIS_KEY = 'ete-sthetic.contacts.contactsSort.axis'
export const CONTACTS_SORT_REV_KEY =
  'ete-sthetic.contacts.contactsSort.reverse'
// Hide KIND:group cards from the person list. Off by default (groups show),
// so nothing changes until the user opts in via the settings toggle.
export const CONTACTS_HIDE_GROUPS_KEY = 'ete-sthetic.contacts.hideGroups'

function readBoolPref(key: string): boolean {
  try {
    return localStorage.getItem(key) === 'true'
  } catch {
    return false
  }
}

function writeBoolPref(key: string, v: boolean): void {
  try {
    localStorage.setItem(key, v ? 'true' : 'false')
  } catch {
    // best-effort
  }
}

export function readBooksSortReverse(): boolean {
  return readBoolPref(CONTACTS_BOOKS_SORT_REV_KEY)
}

export function writeBooksSortReverse(v: boolean): void {
  writeBoolPref(CONTACTS_BOOKS_SORT_REV_KEY, v)
}

export function readContactsSortAxis(): ContactSortAxis {
  try {
    const v = localStorage.getItem(CONTACTS_SORT_AXIS_KEY)
    if (
      v === 'given' ||
      v === 'family' ||
      v === 'fn' ||
      v === 'modified' ||
      v === 'added'
    ) {
      return v
    }
  } catch {
    // ignore
  }
  return 'fn'
}

export function writeContactsSortAxis(v: ContactSortAxis): void {
  try {
    localStorage.setItem(CONTACTS_SORT_AXIS_KEY, v)
  } catch {
    // best-effort
  }
}

export function readContactsSortReverse(): boolean {
  return readBoolPref(CONTACTS_SORT_REV_KEY)
}

export function writeContactsSortReverse(v: boolean): void {
  writeBoolPref(CONTACTS_SORT_REV_KEY, v)
}

export function readHideGroups(): boolean {
  return readBoolPref(CONTACTS_HIDE_GROUPS_KEY)
}

export function writeHideGroups(v: boolean): void {
  writeBoolPref(CONTACTS_HIDE_GROUPS_KEY, v)
}

// ---- shared change event ----

export const CONTACTS_PREFERENCES_CHANGED_EVENT =
  'ete-sthetic:contacts-preferences-changed'

export function dispatchContactsPreferencesChanged(): void {
  try {
    window.dispatchEvent(new CustomEvent(CONTACTS_PREFERENCES_CHANGED_EVENT))
  } catch {
    // not fatal
  }
}

// ---- non-React snapshot (useful for GlobalSettings init) ----

export interface ContactsPreferencesSnapshot {
  zoom: { books: number; list: number; detail: number }
  activeSyncMin: number
  bgSyncMin: number
  switchFreshMin: number
  booksSortReverse: boolean
  contactsSortAxis: ContactSortAxis
  contactsSortReverse: boolean
  hideGroups: boolean
}

export function readContactsPreferencesSnapshot(): ContactsPreferencesSnapshot {
  return {
    zoom: {
      books: readContactsZoom('books'),
      list: readContactsZoom('list'),
      detail: readContactsZoom('detail'),
    },
    activeSyncMin: readContactsActiveSyncMin(),
    bgSyncMin: readContactsBgSyncMin(),
    switchFreshMin: readContactsSwitchFreshMin(),
    booksSortReverse: readBooksSortReverse(),
    contactsSortAxis: readContactsSortAxis(),
    contactsSortReverse: readContactsSortReverse(),
    hideGroups: readHideGroups(),
  }
}
