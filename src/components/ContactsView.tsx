import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import type { DragEvent as ReactDragEvent } from 'react'
import type { CollectionInfo, ContactItem, VCard } from '../types'
import {
  buildFolderRows,
  collectionLeafName,
  readCollapsedSet,
  toggleCollapsed,
  writeCollapsedSet,
} from '../services/collectionFolders'
import {
  createAddressBook,
  createContact,
  deleteCollection,
  deleteContact,
  listAddressBooks,
  listContactItems,
  logout,
  moveContactsToCollection,
  updateCollectionMeta,
  updateContact,
  type ContactSyncResult,
} from '../services/etebase'
import { emptyVCard } from '../services/vcard'
import {
  loadAddressBooksList,
  loadContactSnapshot,
  saveAddressBooksList,
  saveContactSnapshot,
} from '../services/contactsnapshot'
import { getContactMemory, patchContactMemory } from '../services/contactstore'
import {
  compactSyncAge,
  registerSyncAllHandler,
  setModuleSyncFailed,
  setModuleSyncing,
} from '../services/syncStatus'
import { onCollectionChanged } from '../services/windowSync'
import { useInactiveOpacities } from '../hooks/useInactiveOpacities'
import { ContactCard, Avatar } from './contacts/ContactCard'
import { ContactEditor } from './contacts/ContactEditor'
import { ContactSearchModal } from './contacts/ContactSearchModal'
import { ConfirmModal } from './ConfirmModal'
import { ContextMenu, type ContextMenuState } from './ContextMenu'
import { ContactsSettingsPopover } from './ContactsSettingsPopover'
import { Hint } from './Hint'

type Mode = 'view' | 'edit' | 'create'
type ContactsFocusZone = 'books' | 'list' | 'detail'

// Synthetic pseudo-book for the sidebar's "All contacts" row. It is not a
// real Etebase collection, so the sync / create / move paths special-case it.
const ALL_BOOKS = '__all__'
const ALL_BOOKS_LABEL = 'All contacts'

const FOCUS_ZONE_KEY = 'ete-sthetic.contacts.focusZone'

function readFocusZone(): ContactsFocusZone {
  try {
    const raw = localStorage.getItem(FOCUS_ZONE_KEY)
    if (raw === 'books' || raw === 'list' || raw === 'detail') return raw
  } catch {
    /* ignore */
  }
  return 'list'
}

const ZOOM_MIN = 0.6
const ZOOM_MAX = 2
const ZOOM_STEP = 0.1
const ZOOM_KEY: Record<ContactsFocusZone, string> = {
  books: 'ete-sthetic.contacts.zoom.books',
  list: 'ete-sthetic.contacts.zoom.list',
  detail: 'ete-sthetic.contacts.zoom.detail',
}

function clampZoom(n: number): number {
  if (!Number.isFinite(n)) return 1
  return Math.max(ZOOM_MIN, Math.min(ZOOM_MAX, Math.round(n * 100) / 100))
}

function readZoom(zone: ContactsFocusZone): number {
  try {
    const raw = localStorage.getItem(ZOOM_KEY[zone])
    if (raw == null) return 1
    return clampZoom(Number(raw))
  } catch {
    return 1
  }
}

function writeZoom(zone: ContactsFocusZone, value: number) {
  try {
    localStorage.setItem(ZOOM_KEY[zone], String(value))
  } catch {
    /* not fatal */
  }
}

const BOOKS_WIDTH_KEY = 'ete-sthetic.contacts.booksWidth'
const LIST_WIDTH_KEY = 'ete-sthetic.contacts.listWidth'
const BOOKS_MIN_WIDTH = 140
const BOOKS_MAX_WIDTH = 360
const BOOKS_DEFAULT_WIDTH = 208 // matches the legacy w-52
const LIST_MIN_WIDTH = 220
const LIST_MAX_WIDTH = 600
const LIST_DEFAULT_WIDTH = 320 // matches the legacy w-80

function readPaneWidth(key: string, fallback: number): number {
  try {
    const raw = localStorage.getItem(key)
    if (raw == null) return fallback
    const n = Number(raw)
    if (!Number.isFinite(n)) return fallback
    return n
  } catch {
    return fallback
  }
}

function writePaneWidth(key: string, value: number) {
  try {
    localStorage.setItem(key, String(value))
  } catch {
    /* not fatal */
  }
}

// Adaptive sync settings (all in minutes; 0 = off/manual). Mirrors the
// tasks module: the active book refreshes frequently, other books much
// less often, switching to a book kicks a delta sync only if its
// snapshot is older than the freshness window.
const CONTACTS_ACTIVE_SYNC_KEY = 'ete-sthetic.contacts.activeSyncMin'
const CONTACTS_BG_SYNC_KEY = 'ete-sthetic.contacts.bgSyncMin'
const CONTACTS_SWITCH_FRESH_KEY = 'ete-sthetic.contacts.switchFreshMin'
const CONTACTS_ACTIVE_SYNC_OPTIONS = [0, 1, 5, 15, 30, 60] as const
const CONTACTS_BG_SYNC_OPTIONS = [0, 30, 60, 240, 720, 1440] as const
const CONTACTS_SWITCH_FRESH_OPTIONS = [0, 15, 30, 60, 240] as const
const CONTACTS_DEFAULT_ACTIVE_SYNC_MIN = 5
const CONTACTS_DEFAULT_BG_SYNC_MIN = 240
const CONTACTS_DEFAULT_SWITCH_FRESH_MIN = 60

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

function writeIntPref(key: string, n: number) {
  try {
    localStorage.setItem(key, String(n))
  } catch {
    /* not fatal */
  }
}

function message(e: unknown): string {
  return e instanceof Error ? e.message : 'Something went wrong'
}

function isAbort(e: unknown): boolean {
  return e instanceof Error && e.name === 'AbortError'
}

// Merge an incremental sync delta into the existing contact list.
function mergeContacts(
  existing: ContactItem[],
  result: ContactSyncResult,
): ContactItem[] {
  const byUid = new Map(existing.map((c) => [c.itemUid, c]))
  for (const uid of result.removed) byUid.delete(uid)
  for (const it of result.items) byUid.set(it.itemUid, it)
  return [...byUid.values()]
}

function liveBooks(books: CollectionInfo[]): CollectionInfo[] {
  return books.filter((b) => !b.isDeleted)
}

export type ContactSortAxis =
  | 'fn'
  | 'given'
  | 'family'
  | 'modified'
  | 'added'

function sortKey(c: ContactItem, axis: ContactSortAxis): string {
  if (axis === 'given') return c.card.name.given || c.card.fn
  if (axis === 'family') return c.card.name.family || c.card.fn
  return c.card.fn
}

function sortContacts(
  contacts: ContactItem[],
  axis: ContactSortAxis = 'fn',
  reverse = false,
): ContactItem[] {
  // The mtime-based axes sort numerically; the rest fall back to a
  // locale-aware string compare. We do a stable sort by mtime descending
  // (newest first), with `null` mtime rows pinned to the end regardless
  // of reverse — they're missing data, not "ancient", and bouncing them
  // to the top under reverse would be confusing.
  if (axis === 'modified' || axis === 'added') {
    const arr = [...contacts].sort((a, b) => {
      const am = a.mtime
      const bm = b.mtime
      if (am === null && bm === null) {
        // Fall back to display name so the tail is at least readable.
        return a.card.fn.localeCompare(b.card.fn, undefined, {
          sensitivity: 'base',
        })
      }
      if (am === null) return 1
      if (bm === null) return -1
      return bm - am
    })
    return reverse
      ? [...arr.filter((c) => c.mtime !== null).reverse(), ...arr.filter((c) => c.mtime === null)]
      : arr
  }
  const cmp = (a: ContactItem, b: ContactItem) =>
    sortKey(a, axis).localeCompare(sortKey(b, axis), undefined, {
      sensitivity: 'base',
    })
  const arr = [...contacts].sort(cmp)
  return reverse ? arr.reverse() : arr
}

function sortBooks(
  books: CollectionInfo[],
  reverse = false,
): CollectionInfo[] {
  const arr = [...books].sort((a, b) =>
    a.name.localeCompare(b.name, undefined, { sensitivity: 'base' }),
  )
  return reverse ? arr.reverse() : arr
}

const BOOKS_SORT_REV_KEY = 'ete-sthetic.contacts.booksSort.reverse'
const CONTACTS_SORT_AXIS_KEY = 'ete-sthetic.contacts.contactsSort.axis'
const CONTACTS_SORT_REV_KEY = 'ete-sthetic.contacts.contactsSort.reverse'
// Hide KIND:group cards from the person list. Off by default (groups show),
// so nothing changes until the user opts in via the settings toggle.
const HIDE_GROUPS_KEY = 'ete-sthetic.contacts.hideGroups'
// Address books the user has hidden ("archive" books kept out of the way).
// Persisted across restarts — unlike the calendar's session-only hidden
// set — because an archive book is meant to stay collapsed indefinitely.
const HIDDEN_BOOKS_KEY = 'ete-sthetic.contacts.hiddenBooks'
const CONTACTS_FOLDERS_COLLAPSED_KEY =
  'ete-sthetic.contacts.sidebarFolders.collapsed'

function readHiddenBooks(): Set<string> {
  try {
    const raw = localStorage.getItem(HIDDEN_BOOKS_KEY)
    if (!raw) return new Set()
    const arr = JSON.parse(raw)
    return Array.isArray(arr) ? new Set(arr.filter((x) => typeof x === 'string')) : new Set()
  } catch {
    return new Set()
  }
}
function writeHiddenBooks(set: Set<string>): void {
  try {
    localStorage.setItem(HIDDEN_BOOKS_KEY, JSON.stringify([...set]))
  } catch {
    // best-effort
  }
}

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
function readSortAxisPref(): ContactSortAxis {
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
function writeSortAxisPref(v: ContactSortAxis): void {
  try {
    localStorage.setItem(CONTACTS_SORT_AXIS_KEY, v)
  } catch {
    // best-effort
  }
}

interface ContactsViewProps {
  onLoggedOut: () => void
  // App-level handoff for "open this contact" requests from other
  // modules (today: the calendar birthdays overlay). When non-null
  // on mount or when the prop changes, the view jumps to that book
  // + contact and signals consumption via `onPendingOpenConsumed`
  // so App can clear the state and not re-fire on the next render.
  pendingOpen?: { bookUid: string; contactItemUid: string } | null
  onPendingOpenConsumed?: () => void
}

export function ContactsView({
  onLoggedOut,
  pendingOpen,
  onPendingOpenConsumed,
}: ContactsViewProps) {
  const inactiveOpacities = useInactiveOpacities('contacts')
  // Seeded synchronously from the process-lifetime cache so a module
  // switch and back is instant (no flash, no spinner).
  const [addressBooks, setAddressBooks] = useState<CollectionInfo[] | null>(
    () => getContactMemory().addressBooks,
  )
  const [contactsByBook, setContactsByBook] = useState<
    Map<string, ContactItem[]>
  >(() => new Map(getContactMemory().contactsByBook))
  const [stokenByBook, setStokenByBook] = useState<Map<string, string>>(
    () => new Map(getContactMemory().stokenByBook),
  )
  // Last successful sync time per book — drives the "Synced HH:MM"
  // stamp in the contact-list header.
  const [lastSyncedAt, setLastSyncedAt] = useState<Map<string, number>>(
    () => new Map(getContactMemory().lastSyncedAt),
  )
  const [activeBook, setActiveBook] = useState<string | null>(
    () => getContactMemory().activeBook,
  )
  const [selectedUid, setSelectedUid] = useState<string | null>(
    () => getContactMemory().selectedContact,
  )
  const [search, setSearch] = useState('')
  // Cross-address-book search modal (Ctrl/Cmd+Shift+F).
  const [globalSearchOpen, setGlobalSearchOpen] = useState(false)
  // A pending "jump to this contact in that book" from the global search —
  // consumed by an effect that switches books first, then selects.
  const [jumpTarget, setJumpTarget] = useState<{
    bookUid: string
    itemUid: string
  } | null>(null)
  const [mode, setMode] = useState<Mode>('view')
  const [editorSeed, setEditorSeed] = useState<VCard | null>(null)
  const [editorKey, setEditorKey] = useState(0)
  const [savingContact, setSavingContact] = useState(false)
  const [deletingUids, setDeletingUids] = useState<string[] | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [syncing, setSyncing] = useState<Set<string>>(() => new Set())
  // Per-book sync errors. A book lingers in this map until its next
  // successful sync — that way the user can spot which books need a
  // retry without the failure scrolling off-screen behind the next
  // operation's transient `error`.
  const [errorByBook, setErrorByBook] = useState<Map<string, string>>(
    () => new Map(),
  )
  // Sort prefs for the books column and the contact list. Books gets
  // a reverse toggle only (name is the only useful axis); contacts
  // gets axis (FN / given / family) + reverse.
  const [booksSortReverse, setBooksSortReverseState] = useState(() =>
    readBoolPref(BOOKS_SORT_REV_KEY),
  )
  const setBooksSortReverse = useCallback((v: boolean) => {
    setBooksSortReverseState(v)
    writeBoolPref(BOOKS_SORT_REV_KEY, v)
  }, [])
  const [contactsSortAxis, setContactsSortAxisState] =
    useState<ContactSortAxis>(() => readSortAxisPref())
  const setContactsSortAxis = useCallback((v: ContactSortAxis) => {
    setContactsSortAxisState(v)
    writeSortAxisPref(v)
  }, [])
  const [contactsSortReverse, setContactsSortReverseState] = useState(() =>
    readBoolPref(CONTACTS_SORT_REV_KEY),
  )
  const setContactsSortReverse = useCallback((v: boolean) => {
    setContactsSortReverseState(v)
    writeBoolPref(CONTACTS_SORT_REV_KEY, v)
  }, [])
  // Whether KIND:group cards are hidden from the person list.
  const [hideGroups, setHideGroupsState] = useState(() =>
    readBoolPref(HIDE_GROUPS_KEY),
  )
  const toggleHideGroups = useCallback(() => {
    setHideGroupsState((v) => {
      const next = !v
      writeBoolPref(HIDE_GROUPS_KEY, next)
      return next
    })
  }, [])
  const [booksLoading, setBooksLoading] = useState(
    () => getContactMemory().addressBooks == null,
  )

  // Address-book inline editing.
  const [bookDraft, setBookDraft] = useState<
    { mode: 'create' } | { mode: 'rename'; uid: string } | null
  >(null)
  const [bookDraftText, setBookDraftText] = useState('')
  const [deletingBook, setDeletingBook] = useState<CollectionInfo | null>(null)
  const [ctxMenu, setCtxMenu] = useState<ContextMenuState | null>(null)
  // Multi-selection. `selectedUid` stays the primary (it drives the detail
  // pane); `selectedUids` is the whole selection and `anchorUid` the origin
  // for Shift-range selection. Plain clicks and arrow-nav collapse to one;
  // Shift extends from the anchor; Ctrl/Cmd toggles individual rows.
  const [selectedUids, setSelectedUids] = useState<Set<string>>(() => {
    const uid = getContactMemory().selectedContact
    return uid ? new Set([uid]) : new Set()
  })
  const [anchorUid, setAnchorUid] = useState<string | null>(
    () => getContactMemory().selectedContact,
  )
  // Mirror of the primary for callbacks (syncBook) that shouldn't
  // re-subscribe on every selection change.
  const selectedUidRef = useRef(selectedUid)
  useEffect(() => {
    selectedUidRef.current = selectedUid
  }, [selectedUid])

  const selectOnly = useCallback((uid: string | null) => {
    setSelectedUid(uid)
    setSelectedUids(uid ? new Set([uid]) : new Set())
    setAnchorUid(uid)
  }, [])

  // Drag-to-move state. `draggingContactUids` are the contacts currently
  // being dragged from the active book's list (one, or the whole
  // selection); `dragOverBook` is the address-book row the pointer is
  // hovering as a drop target (for highlight + drop).
  const [draggingContactUids, setDraggingContactUids] = useState<string[]>([])
  const [dragOverBook, setDragOverBook] = useState<string | null>(null)
  // Hidden ("archived") address books + whether the collapsed Hidden
  // section is expanded. The set persists; the expand toggle is session-only.
  const [hiddenBooks, setHiddenBooksState] = useState<Set<string>>(
    () => readHiddenBooks(),
  )
  const [showHiddenBooks, setShowHiddenBooks] = useState(false)
  const [collapsedFolders, setCollapsedFolders] = useState<Set<string>>(
    () => readCollapsedSet(CONTACTS_FOLDERS_COLLAPSED_KEY),
  )
  const toggleFolder = useCallback((key: string) => {
    const next = toggleCollapsed(collapsedFolders, key)
    writeCollapsedSet(CONTACTS_FOLDERS_COLLAPSED_KEY, next)
    setCollapsedFolders(next)
  }, [collapsedFolders])
  const toggleBookHidden = useCallback(
    (uid: string) => {
      setHiddenBooksState((prev) => {
        const next = new Set(prev)
        if (next.has(uid)) next.delete(uid)
        else next.add(uid)
        writeHiddenBooks(next)
        return next
      })
    },
    [],
  )

  // Zone meta-navigation. Mirrors the tasks module: Ctrl+L / Ctrl+T /
  // Ctrl+E target the three zones, Ctrl+←/→ step between them, and the
  // out-of-focus panes fade. Persisted so a remount lands where the
  // user left off.
  const [focusZone, setFocusZone] = useState<ContactsFocusZone>(readFocusZone)
  useEffect(() => {
    try {
      localStorage.setItem(FOCUS_ZONE_KEY, focusZone)
    } catch {
      /* ignore */
    }
  }, [focusZone])

  // Per-zone zoom (independent factors per pane). Ctrl/Cmd +/-/0 from
  // within the focused zone steps / resets it; the settings popover
  // exposes the same controls as labelled +/-/reset rows. Each zone's
  // factor is persisted independently.
  const [zoom, setZoom] = useState<Record<ContactsFocusZone, number>>(() => ({
    books: readZoom('books'),
    list: readZoom('list'),
    detail: readZoom('detail'),
  }))
  const adjustZoom = useCallback(
    (zone: ContactsFocusZone, delta: number | 'reset') => {
      setZoom((cur) => {
        const next = delta === 'reset' ? 1 : clampZoom(cur[zone] + delta)
        if (next === cur[zone]) return cur
        writeZoom(zone, next)
        return { ...cur, [zone]: next }
      })
    },
    [],
  )

  // Settings popover toggle.
  const [settingsOpen, setSettingsOpen] = useState(false)

  async function handleLogout() {
    await logout()
    onLoggedOut()
  }

  // Adaptive-sync cadence. Active book refreshes on a fast cadence,
  // other books on a slow one, and switching to a book triggers a
  // delta sync only if its snapshot is older than the freshness
  // window. All three are exposed in the contacts settings popover.
  const [activeSyncMin, setActiveSyncMinState] = useState(() =>
    readIntPref(
      CONTACTS_ACTIVE_SYNC_KEY,
      CONTACTS_ACTIVE_SYNC_OPTIONS,
      CONTACTS_DEFAULT_ACTIVE_SYNC_MIN,
    ),
  )
  const [bgSyncMin, setBgSyncMinState] = useState(() =>
    readIntPref(
      CONTACTS_BG_SYNC_KEY,
      CONTACTS_BG_SYNC_OPTIONS,
      CONTACTS_DEFAULT_BG_SYNC_MIN,
    ),
  )
  const [switchFreshMin, setSwitchFreshMinState] = useState(() =>
    readIntPref(
      CONTACTS_SWITCH_FRESH_KEY,
      CONTACTS_SWITCH_FRESH_OPTIONS,
      CONTACTS_DEFAULT_SWITCH_FRESH_MIN,
    ),
  )
  const setActiveSyncMin = useCallback((n: number) => {
    setActiveSyncMinState(n)
    writeIntPref(CONTACTS_ACTIVE_SYNC_KEY, n)
  }, [])
  const setBgSyncMin = useCallback((n: number) => {
    setBgSyncMinState(n)
    writeIntPref(CONTACTS_BG_SYNC_KEY, n)
  }, [])
  const setSwitchFreshMin = useCallback((n: number) => {
    setSwitchFreshMinState(n)
    writeIntPref(CONTACTS_SWITCH_FRESH_KEY, n)
  }, [])

  // Drag-to-resize widths for the two left panes. The detail pane fills
  // the remaining space; only books and list carry an explicit width.
  const [booksWidth, setBooksWidth] = useState<number>(() =>
    readPaneWidth(BOOKS_WIDTH_KEY, BOOKS_DEFAULT_WIDTH),
  )
  const [listWidth, setListWidth] = useState<number>(() =>
    readPaneWidth(LIST_WIDTH_KEY, LIST_DEFAULT_WIDTH),
  )
  const [isResizingBooks, setIsResizingBooks] = useState(false)
  const [isResizingList, setIsResizingList] = useState(false)

  const handleBooksResizeStart = useCallback(
    (e: React.MouseEvent) => {
      e.preventDefault()
      const startX = e.clientX
      const startWidth = booksWidth
      let latest = startWidth
      setIsResizingBooks(true)
      const onMove = (ev: MouseEvent) => {
        const next = Math.max(
          BOOKS_MIN_WIDTH,
          Math.min(BOOKS_MAX_WIDTH, startWidth + (ev.clientX - startX)),
        )
        latest = next
        setBooksWidth(next)
      }
      const onUp = () => {
        setIsResizingBooks(false)
        window.removeEventListener('mousemove', onMove)
        window.removeEventListener('mouseup', onUp)
        writePaneWidth(BOOKS_WIDTH_KEY, latest)
      }
      window.addEventListener('mousemove', onMove)
      window.addEventListener('mouseup', onUp)
    },
    [booksWidth],
  )

  const handleListResizeStart = useCallback(
    (e: React.MouseEvent) => {
      e.preventDefault()
      const startX = e.clientX
      const startWidth = listWidth
      let latest = startWidth
      setIsResizingList(true)
      const onMove = (ev: MouseEvent) => {
        const next = Math.max(
          LIST_MIN_WIDTH,
          Math.min(LIST_MAX_WIDTH, startWidth + (ev.clientX - startX)),
        )
        latest = next
        setListWidth(next)
      }
      const onUp = () => {
        setIsResizingList(false)
        window.removeEventListener('mousemove', onMove)
        window.removeEventListener('mouseup', onUp)
        writePaneWidth(LIST_WIDTH_KEY, latest)
      }
      window.addEventListener('mousemove', onMove)
      window.addEventListener('mouseup', onUp)
    },
    [listWidth],
  )

  const cancelledRef = useRef(false)
  const searchRef = useRef<HTMLInputElement>(null)
  // The detail pane, focused after a save so the keyboard lands back on the
  // contact card (the editor's inputs have just unmounted). A one-shot flag
  // gates it so we only grab focus right after a save, not on every
  // mode→view transition (e.g. a plain Cancel).
  const detailRef = useRef<HTMLElement>(null)
  const focusDetailAfterSave = useRef(false)

  useEffect(() => {
    cancelledRef.current = false
    return () => {
      cancelledRef.current = true
    }
  }, [])

  // Mirror state into the process-lifetime cache so a module switch and
  // back is instant (matches calstore / taskstore).
  useEffect(() => {
    patchContactMemory({
      addressBooks,
      contactsByBook,
      stokenByBook,
      lastSyncedAt,
      activeBook,
      selectedContact: selectedUid,
      warmed: true,
    })
  }, [
    addressBooks,
    contactsByBook,
    stokenByBook,
    lastSyncedAt,
    activeBook,
    selectedUid,
  ])

  // Persist the address books list to disk whenever it changes, so the
  // next cold start can hydrate from it (see the mount effect above).
  // Create/rename/delete optimistically mutate `addressBooks`, so this
  // mirror keeps the disk cache in lockstep without each call site
  // remembering to call saveAddressBooksList.
  useEffect(() => {
    if (addressBooks && addressBooks.length > 0) {
      void saveAddressBooksList(addressBooks)
    }
  }, [addressBooks])

  // Persist the active book's contacts to disk (debounced) so a cold start
  // renders instantly from the snapshot before the network sync lands.
  useEffect(() => {
    if (!activeBook) return
    const contacts = contactsByBook.get(activeBook)
    if (!contacts) return
    const id = setTimeout(() => {
      void saveContactSnapshot({
        version: 1,
        uid: activeBook,
        contacts,
        stoken: stokenByBook.get(activeBook),
        lastSyncedAt: Date.now(),
      })
    }, 400)
    return () => clearTimeout(id)
  }, [activeBook, contactsByBook, stokenByBook])

  // Sync one address book — full when it has no stoken yet, incremental
  // otherwise.
  const syncBook = useCallback(async (uid: string) => {
    setSyncing((s) => new Set(s).add(uid))
    try {
      const fromStoken = getContactMemory().stokenByBook.get(uid) || undefined
      const result = await listContactItems(uid, { fromStoken })
      if (cancelledRef.current) return
      const existing = getContactMemory().contactsByBook.get(uid) ?? []
      const merged = fromStoken
        ? mergeContacts(existing, result)
        : result.items
      setContactsByBook((prev) => new Map(prev).set(uid, merged))
      if (result.stoken) {
        setStokenByBook((prev) => new Map(prev).set(uid, result.stoken))
      }
      // Auto-select the first contact (and drop a stale selection if the
      // user's pick was removed server-side) — but ONLY for the active
      // book. sync-all and background sync also run this for other books,
      // which must not hijack the visible selection.
      if (uid === getContactMemory().activeBook) {
        const current = selectedUidRef.current
        const next =
          current && merged.some((c) => c.itemUid === current)
            ? current
            : (sortContacts(merged, contactsSortAxis, contactsSortReverse)[0]
                ?.itemUid ?? null)
        if (next !== current) selectOnly(next)
      }
      setLastSyncedAt((prev) => new Map(prev).set(uid, Date.now()))
      setError(null)
      // Successful sync clears any previously-recorded failure for this
      // book — the warning icon disappears from its row.
      setErrorByBook((prev) => {
        if (!prev.has(uid)) return prev
        const next = new Map(prev)
        next.delete(uid)
        return next
      })
    } catch (e) {
      if (!cancelledRef.current && !isAbort(e)) {
        const m = message(e)
        setError(m)
        setErrorByBook((prev) => new Map(prev).set(uid, m))
      }
    } finally {
      if (!cancelledRef.current) {
        setSyncing((s) => {
          const n = new Set(s)
          n.delete(uid)
          return n
        })
      }
    }
  }, [selectOnly, contactsSortAxis, contactsSortReverse])

  // First mount: seed instantly from the in-memory cache, then load the
  // address books from the network and sync the active one (disk snapshot
  // first for a cold start).
  // Network sync on mount. State was already seeded synchronously from
  // getContactMemory() via useState initializers, so this only fetches
  // deltas — no flash, no synchronous setState in the effect body.
  useEffect(() => {
    let cancelled = false
    void (async () => {
      // Cold start: hydrate the address books LIST from disk first so the
      // books column renders immediately. Without this, `addressBooks`
      // stays null until the network listAddressBooks() resolves, so the
      // column shows nothing even though contacts are already cached
      // per-book on disk. The network listAddressBooks below reconciles
      // afterward (pruning orphans, updating names).
      if (!getContactMemory().addressBooks) {
        const cachedBooks = await loadAddressBooksList()
        if (!cancelled && cachedBooks && cachedBooks.length > 0) {
          setAddressBooks((cur) => cur ?? cachedBooks)
          const liveCached = liveBooks(cachedBooks)
          const prevCached = getContactMemory().activeBook
          const activeCached =
            prevCached === ALL_BOOKS ||
            (prevCached && liveCached.some((b) => b.uid === prevCached))
              ? prevCached
              : (liveCached[0]?.uid ?? null)
          if (activeCached) {
            setActiveBook(activeCached)
            // The network pass below hydrates every book for "All".
            if (
              activeCached !== ALL_BOOKS &&
              !getContactMemory().contactsByBook.has(activeCached)
            ) {
              const snap = await loadContactSnapshot(activeCached)
              if (!cancelled && snap) {
                setContactsByBook((p) =>
                  new Map(p).set(activeCached, snap.contacts),
                )
                if (snap.stoken) {
                  setStokenByBook((p) =>
                    new Map(p).set(activeCached, snap.stoken!),
                  )
                }
                setLastSyncedAt((p) =>
                  new Map(p).set(activeCached, snap.lastSyncedAt),
                )
              }
            }
          }
        }
      }

      let books: CollectionInfo[]
      try {
        books = await listAddressBooks()
      } catch (e) {
        if (!cancelled) {
          setError(message(e))
          setBooksLoading(false)
        }
        return
      }
      if (cancelled) return
      setAddressBooks(books)
      void saveAddressBooksList(books)
      setBooksLoading(false)
      const live = liveBooks(books)
      const prev = getContactMemory().activeBook
      const active =
        prev === ALL_BOOKS ||
        (prev && live.some((b) => b.uid === prev))
          ? prev
          : (live[0]?.uid ?? null)
      if (!active) return
      setActiveBook(active)
      if (active === ALL_BOOKS) {
        // Hydrate every book's snapshot, then delta-sync each so the
        // combined list is complete and fresh.
        for (const b of live) {
          if (!getContactMemory().contactsByBook.has(b.uid)) {
            const snap = await loadContactSnapshot(b.uid)
            if (cancelled) return
            if (snap) {
              setContactsByBook((p) => new Map(p).set(b.uid, snap.contacts))
              if (snap.stoken) {
                setStokenByBook((p) => new Map(p).set(b.uid, snap.stoken!))
              }
              setLastSyncedAt((p) =>
                new Map(p).set(b.uid, snap.lastSyncedAt),
              )
            }
          }
        }
        await Promise.all(live.map((b) => syncBook(b.uid)))
        return
      }
      if (!getContactMemory().contactsByBook.has(active)) {
        const snap = await loadContactSnapshot(active)
        if (cancelled) return
        if (snap) {
          setContactsByBook((p) => new Map(p).set(active, snap.contacts))
          if (snap.stoken) {
            setStokenByBook((p) => new Map(p).set(active, snap.stoken!))
          }
          setLastSyncedAt((p) =>
            new Map(p).set(active, snap.lastSyncedAt),
          )
        }
      }
      await syncBook(active)
    })()
    return () => {
      cancelled = true
    }
  }, [syncBook])

  // Adaptive cadence: while a book is active, refresh it on the fast
  // interval. Disabled when 0 ("manual"). Same shape as the tasks
  // module's active-list refresher.
  useEffect(() => {
    if (!activeBook || activeSyncMin <= 0) return
    const ms = activeSyncMin * 60_000
    const id = setInterval(() => {
      if (cancelledRef.current) return
      if (activeBook === ALL_BOOKS) {
        for (const b of liveBooks(addressBooks ?? [])) {
          const last = getContactMemory().lastSyncedAt.get(b.uid)
          if (last === undefined || Date.now() - last >= ms) {
            void syncBook(b.uid)
          }
        }
        return
      }
      const last = getContactMemory().lastSyncedAt.get(activeBook)
      if (last === undefined || Date.now() - last >= ms) {
        void syncBook(activeBook)
      }
    }, ms)
    return () => clearInterval(id)
  }, [activeBook, activeSyncMin, addressBooks, syncBook])

  // Adaptive cadence: every `bgSyncMin` minutes, refresh OTHER books
  // (everything except the active one) that haven't synced inside the
  // window. Disabled when 0.
  useEffect(() => {
    // "All contacts" already refreshes every book on the active cadence
    // above, so the slow "other books" pass would just duplicate it.
    if (bgSyncMin <= 0 || !addressBooks || activeBook === ALL_BOOKS) return
    const ms = bgSyncMin * 60_000
    const tick = () => {
      if (cancelledRef.current) return
      for (const b of liveBooks(addressBooks)) {
        if (b.uid === activeBook) continue
        const last = getContactMemory().lastSyncedAt.get(b.uid)
        if (last === undefined || Date.now() - last >= ms) {
          void syncBook(b.uid)
        }
      }
    }
    const id = setInterval(tick, ms)
    return () => clearInterval(id)
  }, [bgSyncMin, addressBooks, activeBook, syncBook])

  // Push contacts-module sync state into the global SyncStatusPill.
  useEffect(() => {
    setModuleSyncing('contacts', syncing.size > 0)
  }, [syncing])
  useEffect(() => {
    setModuleSyncFailed('contacts', errorByBook.size > 0)
  }, [errorByBook])
  // Sync-all: kick a syncBook for every live book. Failures surface via
  // errorByBook (above); we don't re-throw. Shared by the global sync
  // pill (registered below) and the contact-list header's "sync all"
  // button.
  const syncAllBooks = useCallback(async () => {
    const live = addressBooks ? addressBooks.filter((b) => !b.isDeleted) : []
    await Promise.all(live.map((b) => syncBook(b.uid)))
  }, [addressBooks, syncBook])
  useEffect(
    () => registerSyncAllHandler('contacts', syncAllBooks),
    [syncAllBooks],
  )

  // Cross-window invalidation: when another ete-sthetic window writes to an
  // address book we already have cached, delta-sync that book. Broadcasts
  // only fire after successful writes, so this cannot ping-pong.
  useEffect(() => {
    let cancelled = false
    let cleanup: (() => void) | undefined
    onCollectionChanged('contacts', (uid) => {
      if (cancelled) return
      if (!getContactMemory().contactsByBook.has(uid)) return
      void syncBook(uid)
    }).then(
      (unlisten) => {
        if (cancelled) unlisten()
        else cleanup = unlisten
      },
      () => {
        // Event plumbing unavailable — next periodic/focus refresh covers it.
      },
    )
    return () => {
      cancelled = true
      cleanup?.()
    }
  }, [syncBook])

  // A clock that ticks every 30s so the per-book "synced N ago" stamps
  // stay fresh without each one owning a timer. Lazy-initialised (not a
  // bare Date.now() in render) to keep the lint purity rules happy.
  const [nowMs, setNowMs] = useState(() => Date.now())
  useEffect(() => {
    const id = window.setInterval(() => setNowMs(Date.now()), 30_000)
    return () => window.clearInterval(id)
  }, [])

  const books = useMemo(
    () =>
      addressBooks
        ? sortBooks(liveBooks(addressBooks), booksSortReverse)
        : [],
    [addressBooks, booksSortReverse],
  )
  // Split into the always-shown list and the collapsed "Hidden" group.
  const visibleBooks = useMemo(
    () => books.filter((b) => !hiddenBooks.has(b.uid)),
    [books, hiddenBooks],
  )
  const hiddenBooksList = useMemo(
    () => books.filter((b) => hiddenBooks.has(b.uid)),
    [books, hiddenBooks],
  )
  // Virtual folders derived from '::' in address-book names. Pure UI; the
  // real UIDs and raw full names are still used for selection, drag/drop and
  // CRUD. Folders are only rendered in the visible and (when expanded) hidden
  // book lists.
  const visibleBookRows = useMemo(
    () => buildFolderRows(visibleBooks, collapsedFolders),
    [visibleBooks, collapsedFolders],
  )
  const hiddenBookRows = useMemo(
    () => buildFolderRows(hiddenBooksList, collapsedFolders),
    [hiddenBooksList, collapsedFolders],
  )
  // Real visible books that are not inside a collapsed folder — these are the
  // only rows keyboard navigation may select.
  const navigableBookUids = useMemo(() => {
    const rows = buildFolderRows(visibleBooks, collapsedFolders)
    return rows
      .filter(
        (r): r is { type: 'collection'; collection: CollectionInfo } =>
          r.type === 'collection',
      )
      .map((r) => r.collection.uid)
  }, [visibleBooks, collapsedFolders])
  const bookNameByUid = useMemo(
    () => new Map((addressBooks ?? []).map((b) => [b.uid, b.name])),
    [addressBooks],
  )

  const isAllBooks = activeBook === ALL_BOOKS

  // The "All contacts" pseudo-book concatenates every live book's cached
  // contacts, including archived ("hidden") books — the point is a single
  // scrollable list regardless of origin. Ownership is tracked per item so
  // edits / deletes / moves from this view still target the real book.
  const allContacts = useMemo(() => {
    const out: ContactItem[] = []
    for (const b of books) out.push(...(contactsByBook.get(b.uid) ?? []))
    return out
  }, [books, contactsByBook])

  const bookUidByContact = useMemo(() => {
    const m = new Map<string, string>()
    for (const b of books) {
      for (const c of contactsByBook.get(b.uid) ?? []) m.set(c.itemUid, b.uid)
    }
    return m
  }, [books, contactsByBook])

  const activeContacts = activeBook
    ? isAllBooks
      ? allContacts
      : contactsByBook.get(activeBook)
    : undefined

  // Oldest per-book sync time across the address books — shown as the
  // aggregate freshness stamp when "All contacts" is active.
  const oldestBookSync = useMemo(() => {
    let oldest: number | null = null
    for (const b of books) {
      const ts = lastSyncedAt.get(b.uid)
      if (ts !== undefined && (oldest === null || ts < oldest)) oldest = ts
    }
    return oldest
  }, [books, lastSyncedAt])

  const filtered = useMemo(() => {
    let all = sortContacts(
      activeContacts ?? [],
      contactsSortAxis,
      contactsSortReverse,
    )
    if (hideGroups) all = all.filter((it) => it.card.kind !== 'group')
    const q = search.trim().toLowerCase()
    if (!q) return all
    return all.filter((it) => {
      const c = it.card
      return (
        c.fn.toLowerCase().includes(q) ||
        c.nickname.toLowerCase().includes(q) ||
        c.org.toLowerCase().includes(q) ||
        c.emails.some((e) => e.value.toLowerCase().includes(q)) ||
        c.phones.some((p) => p.value.toLowerCase().includes(q)) ||
        c.categories.some((cat) => cat.toLowerCase().includes(q))
      )
    })
  }, [activeContacts, search, contactsSortAxis, contactsSortReverse, hideGroups])

  const selectedItem = useMemo(
    () =>
      activeContacts?.find((c) => c.itemUid === selectedUid) ?? null,
    [activeContacts, selectedUid],
  )

  // In "All contacts", mutations must target the contact's real address
  // book rather than the synthetic active id.
  const selectedBookUid = isAllBooks
    ? selectedUid
      ? (bookUidByContact.get(selectedUid) ?? null)
      : null
    : activeBook
  const selectedBookName = selectedBookUid
    ? (bookNameByUid.get(selectedBookUid) ?? null)
    : null

  // Shift-click / Shift-arrow: select everything between the anchor and
  // the clicked row (inclusive). Keeps the anchor put so further shifts
  // grow or shrink the same range; falls back to a plain selection when
  // the anchor is no longer visible.
  const selectRangeTo = useCallback(
    (uid: string) => {
      const target = filtered.findIndex((c) => c.itemUid === uid)
      if (target === -1) {
        selectOnly(uid)
        return
      }
      const anchor =
        anchorUid && filtered.some((c) => c.itemUid === anchorUid)
          ? anchorUid
          : (selectedUid ?? uid)
      const from = filtered.findIndex((c) => c.itemUid === anchor)
      if (from === -1) {
        selectOnly(uid)
        return
      }
      const lo = Math.min(from, target)
      const hi = Math.max(from, target)
      setSelectedUids(
        new Set(filtered.slice(lo, hi + 1).map((c) => c.itemUid)),
      )
      setSelectedUid(uid)
      setAnchorUid(anchor)
    },
    [filtered, anchorUid, selectedUid, selectOnly],
  )

  // Ctrl/Cmd-click: add or remove one row without disturbing the rest.
  const toggleSelected = useCallback(
    (uid: string) => {
      const next = new Set(selectedUids)
      if (next.has(uid)) next.delete(uid)
      else next.add(uid)
      setSelectedUids(next)
      if (next.has(uid)) {
        setSelectedUid(uid)
        setAnchorUid(uid)
      } else if (selectedUid === uid) {
        const primary = next.values().next().value ?? null
        setSelectedUid(primary)
        setAnchorUid(primary)
      }
    },
    [selectedUids, selectedUid],
  )

  // Distinct tags already in use across the active book, for the editor's
  // tag suggestions (consistent reuse / spelling).
  const knownCategories = useMemo(() => {
    const set = new Set<string>()
    for (const it of activeContacts ?? [])
      for (const cat of it.card.categories) {
        const t = cat.trim()
        if (t) set.add(t)
      }
    return [...set].sort((a, b) => a.localeCompare(b))
  }, [activeContacts])

  const selectBook = useCallback(
    (uid: string) => {
      if (uid === activeBook) return
      setActiveBook(uid)
      selectOnly(null)
      setMode('view')
      setSearch('')
      // Switching to a book kicks a delta sync only if it has nothing
      // cached or its snapshot is older than the freshness window. The
      // cold-cache snapshot path always syncs (we have no `lastSyncedAt`
      // until the snapshot is loaded). When `switchFreshMin === 0` the
      // user picked "Always" — every switch syncs.
      const freshMs = switchFreshMin * 60_000
      const isStale = (last: number | undefined) =>
        switchFreshMin === 0 ||
        last === undefined ||
        Date.now() - last >= freshMs
      if (uid === ALL_BOOKS) {
        // No snapshot of its own; refresh each real book that is stale so
        // the combined list is complete.
        for (const b of liveBooks(addressBooks ?? [])) {
          if (isStale(lastSyncedAt.get(b.uid))) void syncBook(b.uid)
        }
        return
      }
      if (!contactsByBook.has(uid)) {
        void (async () => {
          const snap = await loadContactSnapshot(uid)
          if (cancelledRef.current) return
          if (snap) {
            setContactsByBook((p) => new Map(p).set(uid, snap.contacts))
            if (snap.stoken) {
              setStokenByBook((p) => new Map(p).set(uid, snap.stoken!))
            }
            setLastSyncedAt((p) =>
              new Map(p).set(uid, snap.lastSyncedAt),
            )
            if (isStale(snap.lastSyncedAt)) void syncBook(uid)
          } else {
            // No snapshot at all — cold load.
            void syncBook(uid)
          }
        })()
      } else if (isStale(lastSyncedAt.get(uid))) {
        void syncBook(uid)
      }
    },
    [
      activeBook,
      addressBooks,
      contactsByBook,
      syncBook,
      switchFreshMin,
      lastSyncedAt,
      selectOnly,
    ],
  )

  // Hide ("archive") a book. If it's the active one, switch to the first
  // other still-visible book first so the list doesn't keep showing a
  // now-archived book's contacts. (When it's the last visible book there's
  // nothing to fall back to — it just becomes the lone hidden+active book.)
  const hideBook = useCallback(
    (uid: string) => {
      if (uid === activeBook) {
        const fallback = visibleBooks.find((b) => b.uid !== uid)?.uid
        if (fallback) selectBook(fallback)
      }
      toggleBookHidden(uid)
    },
    [activeBook, visibleBooks, selectBook, toggleBookHidden],
  )

  // Consume "open this contact" handoffs from App (the calendar's
  // birthdays overlay is the only source today). Switches to the
  // requested book and selects the contact; signals consumption so
  // App can clear the pending state. If the book isn't active yet,
  // selectBook flips activeBook and this effect re-runs. The
  // set-state-in-effect lint rule is suppressed because reacting to
  // a prop change with state updates IS the intended pattern here —
  // there's no external system to mirror, this is the integration.
  useEffect(() => {
    if (!pendingOpen) return
    const { bookUid, contactItemUid } = pendingOpen
    if (activeBook !== bookUid) {
      // eslint-disable-next-line react-hooks/set-state-in-effect
      selectBook(bookUid)
      return
    }
    selectOnly(contactItemUid)
    setMode('view')
    onPendingOpenConsumed?.()
  }, [pendingOpen, activeBook, selectBook, selectOnly, onPendingOpenConsumed])

  // Same handoff for a pick from the global search: switch to the book if
  // needed, then select the contact (selectBook cold-loads/syncs it).
  useEffect(() => {
    if (!jumpTarget) return
    if (activeBook !== jumpTarget.bookUid) {
      // eslint-disable-next-line react-hooks/set-state-in-effect
      selectBook(jumpTarget.bookUid)
      return
    }
    selectOnly(jumpTarget.itemUid)
    setMode('view')
    setJumpTarget(null)
  }, [jumpTarget, activeBook, selectBook, selectOnly])

  // ---- contact mutations ----

  const startCreate = useCallback(() => {
    // "All contacts" has no real destination book; the user picks one
    // first (the + button is disabled in that view).
    if (!activeBook || activeBook === ALL_BOOKS) return
    setEditorSeed(emptyVCard())
    setEditorKey((k) => k + 1)
    setMode('create')
    // The editor lives in the detail zone — activate it so the pane (and
    // any discard-confirm rendered inside it) isn't dimmed/inactive.
    setFocusZone('detail')
  }, [activeBook])

  const startEdit = useCallback(() => {
    if (!selectedItem) return
    setEditorSeed(selectedItem.card)
    setEditorKey((k) => k + 1)
    setMode('edit')
    setFocusZone('detail')
  }, [selectedItem])

  // Resolve a RELATED entry's value to another contact in this book, so
  // the card can link to it. Matches a `urn:uuid:<uid>` / bare-uid URI
  // against the vCard UID, else an exact (case-insensitive) full-name
  // match. Returns the target itemUid, or null when it's free-text with no
  // matching contact. Self-references are ignored.
  const resolveRelated = useCallback(
    (value: string): string | null => {
      const v = value.trim()
      if (!v || !activeContacts) return null
      const lower = v.toLowerCase()
      const uuid = lower.match(/urn:uuid:([0-9a-f-]+)/)?.[1] ?? null
      for (const it of activeContacts) {
        if (it.itemUid === selectedUid) continue
        const uid = it.card.uid.toLowerCase()
        if ((uuid && uid === uuid) || uid === lower) return it.itemUid
        if (it.card.fn.trim().toLowerCase() === lower) return it.itemUid
      }
      return null
    },
    [activeContacts, selectedUid],
  )

  const openContact = useCallback((itemUid: string) => {
    selectOnly(itemUid)
    setMode('view')
  }, [selectOnly])

  const handleSaveContact = useCallback(
    async (card: VCard) => {
      // In "All contacts" an edit goes back to the contact's real book;
      // creates are blocked there (no unambiguous destination).
      const targetBook =
        mode === 'create'
          ? isAllBooks
            ? null
            : activeBook
          : (selectedBookUid ?? (isAllBooks ? null : activeBook))
      if (!targetBook) return
      setSavingContact(true)
      setError(null)
      try {
        if (mode === 'create') {
          const created = await createContact(targetBook, card)
          if (cancelledRef.current) return
          setContactsByBook((prev) => {
            const next = new Map(prev)
            next.set(targetBook, [
              ...(next.get(targetBook) ?? []),
              created,
            ])
            return next
          })
          selectOnly(created.itemUid)
        } else if (selectedItem) {
          const updated = await updateContact(
            targetBook,
            selectedItem.itemUid,
            card,
          )
          if (cancelledRef.current) return
          setContactsByBook((prev) => {
            const next = new Map(prev)
            next.set(
              targetBook,
              (next.get(targetBook) ?? []).map((c) =>
                c.itemUid === updated.itemUid ? updated : c,
              ),
            )
            return next
          })
        }
        // Back to the read-only card, with the detail zone active and
        // focused (the editor's fields just unmounted).
        setMode('view')
        setFocusZone('detail')
        focusDetailAfterSave.current = true
      } catch (e) {
        if (!cancelledRef.current) setError(message(e))
      } finally {
        if (!cancelledRef.current) setSavingContact(false)
      }
    },
    [
      activeBook,
      isAllBooks,
      mode,
      selectedBookUid,
      selectedItem,
      selectOnly,
    ],
  )

  // Move DOM focus to the detail pane once the card has re-rendered after a
  // save, so arrow-nav / Tab pick up there instead of on a detached input.
  useEffect(() => {
    if (mode === 'view' && focusDetailAfterSave.current) {
      focusDetailAfterSave.current = false
      detailRef.current?.focus()
    }
  }, [mode])

  const confirmDeleteContact = useCallback(async () => {
    const uids = deletingUids
    if (!uids || uids.length === 0 || !activeBook) return
    setDeletingUids(null)
    setError(null)
    const doomed = new Set(uids)
    // Group by owning book so a selection that spans books (possible only
    // in "All contacts") deletes each item from the right collection.
    const byBook = new Map<string, string[]>()
    if (isAllBooks) {
      for (const uid of uids) {
        const book = bookUidByContact.get(uid)
        if (!book) continue
        byBook.set(book, [...(byBook.get(book) ?? []), uid])
      }
    } else {
      byBook.set(activeBook, [...uids])
    }
    if (byBook.size === 0) return
    try {
      for (const [book, list] of byBook) {
        for (const uid of list) await deleteContact(book, uid)
      }
      if (cancelledRef.current) return
      setContactsByBook((prev) => {
        const next = new Map(prev)
        for (const book of byBook.keys()) {
          next.set(
            book,
            (next.get(book) ?? []).filter((c) => !doomed.has(c.itemUid)),
          )
        }
        return next
      })
      const remaining = [...selectedUids].filter((u) => !doomed.has(u))
      setSelectedUids(new Set(remaining))
      if (selectedUid && doomed.has(selectedUid)) {
        const primary = remaining[0] ?? null
        setSelectedUid(primary)
        setAnchorUid(primary)
      }
    } catch (e) {
      if (!cancelledRef.current) {
        setError(message(e))
        // A batch delete can partially succeed server-side; resync the
        // affected books so the list reflects what actually remains.
        for (const book of byBook.keys()) void syncBook(book)
      }
    }
  }, [
    deletingUids,
    activeBook,
    isAllBooks,
    bookUidByContact,
    selectedUids,
    selectedUid,
    syncBook,
  ])

  // Move one or more contacts to another address book (the archive
  // workflow). Copy-then-delete on the server; optimistically drop them
  // from the source's cached list and clear them from the selection. The
  // destination's list refreshes from cache on next visit (or its own
  // background sync) — we splice the moved items in only if that book is
  // already hydrated, so we never show a half-populated book.
  const handleMoveContacts = useCallback(
    async (uids: string[], destBookUid: string) => {
      if (!activeBook || destBookUid === ALL_BOOKS || uids.length === 0) {
        return
      }
      // In "All contacts" a selection can span address books, so group the
      // items by their owning collection first; elsewhere there is exactly
      // one source. Items already in the destination are skipped.
      const bySource = new Map<string, string[]>()
      if (isAllBooks) {
        for (const uid of uids) {
          const source = bookUidByContact.get(uid)
          if (!source || source === destBookUid) continue
          bySource.set(source, [...(bySource.get(source) ?? []), uid])
        }
      } else {
        if (destBookUid === activeBook) return
        bySource.set(activeBook, [...uids])
      }
      if (bySource.size === 0) return
      const moving = new Set(uids)
      setError(null)
      try {
        const moved: ContactItem[] = []
        for (const [source, list] of bySource) {
          moved.push(
            ...(await moveContactsToCollection(source, destBookUid, list)),
          )
        }
        if (cancelledRef.current) return
        setContactsByBook((prev) => {
          const next = new Map(prev)
          for (const source of bySource.keys()) {
            next.set(
              source,
              (next.get(source) ?? []).filter(
                (c) => !moving.has(c.itemUid),
              ),
            )
          }
          // Splice into the destination only if it's already loaded.
          if (next.has(destBookUid) && moved.length > 0) {
            next.set(destBookUid, [...(next.get(destBookUid) ?? []), ...moved])
          }
          return next
        })
        const remaining = [...selectedUids].filter((u) => !moving.has(u))
        setSelectedUids(new Set(remaining))
        if (selectedUid && moving.has(selectedUid)) {
          const primary = remaining[0] ?? null
          setSelectedUid(primary)
          setAnchorUid(primary)
        }
      } catch (e) {
        if (!cancelledRef.current) {
          setError(message(e))
          // A batch move can partially succeed server-side; resync the
          // sources so the list reflects what actually remains.
          for (const source of bySource.keys()) void syncBook(source)
        }
      }
    },
    [
      activeBook,
      isAllBooks,
      bookUidByContact,
      selectedUids,
      selectedUid,
      syncBook,
    ],
  )

  // Drop-target props for an address-book row, shared by the visible and
  // hidden lists. A row only accepts a drop when a contact is being dragged
  // and the row isn't the source (active) book. Dropping runs the same
  // copy-then-delete move as the context-menu "Move to" item.
  const dropPropsForBook = useCallback(
    (bookUid: string) => {
      const canDrop =
        draggingContactUids.length > 0 && bookUid !== activeBook
      return {
        onDragOver: (e: ReactDragEvent) => {
          if (!canDrop) return
          e.preventDefault()
          e.dataTransfer.dropEffect = 'move'
        },
        onDragEnter: (e: ReactDragEvent) => {
          if (!canDrop) return
          e.preventDefault()
          setDragOverBook(bookUid)
        },
        onDragLeave: (e: ReactDragEvent) => {
          // Ignore leave events fired while moving onto a child element —
          // only clear when the pointer actually exits the row.
          if (e.currentTarget.contains(e.relatedTarget as Node | null)) return
          setDragOverBook((cur) => (cur === bookUid ? null : cur))
        },
        onDrop: (e: ReactDragEvent) => {
          if (!canDrop) return
          e.preventDefault()
          const uids = draggingContactUids
          setDraggingContactUids([])
          setDragOverBook(null)
          if (uids.length > 0) void handleMoveContacts(uids, bookUid)
        },
      }
    },
    [draggingContactUids, activeBook, handleMoveContacts],
  )

  // ---- address-book mutations ----

  const commitBookDraft = useCallback(async () => {
    const draft = bookDraft
    const name = bookDraftText.trim()
    setBookDraft(null)
    setBookDraftText('')
    if (!draft || !name) return
    try {
      if (draft.mode === 'create') {
        const book = await createAddressBook(name)
        if (cancelledRef.current) return
        setAddressBooks((prev) => [...(prev ?? []), book])
        selectBook(book.uid)
      } else {
        const updated = await updateCollectionMeta(draft.uid, { name })
        if (cancelledRef.current) return
        setAddressBooks((prev) =>
          (prev ?? []).map((b) => (b.uid === draft.uid ? updated : b)),
        )
      }
    } catch (e) {
      if (!cancelledRef.current) setError(message(e))
    }
  }, [bookDraft, bookDraftText, selectBook])

  const confirmDeleteBook = useCallback(async () => {
    const book = deletingBook
    if (!book) return
    setDeletingBook(null)
    try {
      await deleteCollection(book.uid)
      if (cancelledRef.current) return
      setAddressBooks((prev) => (prev ?? []).filter((b) => b.uid !== book.uid))
      if (activeBook === book.uid) {
        const remaining = liveBooks(
          (addressBooks ?? []).filter((b) => b.uid !== book.uid),
        )
        setActiveBook(remaining[0]?.uid ?? null)
        selectOnly(null)
      }
    } catch (e) {
      if (!cancelledRef.current) setError(message(e))
    }
  }, [deletingBook, activeBook, addressBooks, selectOnly])

  // ---- keyboard ----
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      // The cross-book search modal owns the keyboard while open (its own
      // input handles Esc/↑/↓/↵); don't let this handler also react.
      if (globalSearchOpen) return
      const t = e.target
      const typing =
        t instanceof HTMLInputElement ||
        t instanceof HTMLTextAreaElement ||
        t instanceof HTMLSelectElement
      if (e.key === 'Escape') {
        if (mode !== 'view') {
          // The editor owns Escape while open — it may warn about unsaved
          // changes before closing, so don't tear it down from here.
          return
        }
        // From the search box, Esc steps back down to the contact items:
        // clear the query and blur the input so list arrow-nav and Ctrl+←
        // (both suppressed while a text field is focused) work again.
        if (search) setSearch('')
        if (document.activeElement === searchRef.current) {
          searchRef.current?.blur()
          setFocusZone('list')
        }
        return
      }
      if (mode !== 'view') return
      if (document.querySelector('[role="dialog"]')) return

      // Ctrl/Cmd +/-/0 → zoom the currently-focused zone. Honored even
      // from inside text inputs (it's a global view control).
      if ((e.ctrlKey || e.metaKey) && !e.altKey) {
        if (e.key === '=' || e.key === '+') {
          e.preventDefault()
          adjustZoom(focusZone, ZOOM_STEP)
          return
        }
        if (e.key === '-' || e.key === '_') {
          e.preventDefault()
          adjustZoom(focusZone, -ZOOM_STEP)
          return
        }
        if (e.key === '0') {
          e.preventDefault()
          adjustZoom(focusZone, 'reset')
          return
        }
      }

      // Ctrl/Cmd+N → new contact. Honored even from inside the search
      // field so the search filter doesn't have to be cleared first.
      if (
        (e.ctrlKey || e.metaKey) &&
        !e.altKey &&
        (e.key === 'n' || e.key === 'N')
      ) {
        e.preventDefault()
        startCreate()
        return
      }
      // Ctrl/Cmd+Enter → open the selected contact for editing. Works from
      // anywhere (incl. the search box) as long as a contact is selected —
      // matches the tasks module's "Ctrl+Enter opens the item".
      if (
        (e.ctrlKey || e.metaKey) &&
        !e.altKey &&
        e.key === 'Enter' &&
        selectedUid
      ) {
        e.preventDefault()
        startEdit()
        return
      }
      // Ctrl/Cmd+Shift+F → search across EVERY address book (a modal that
      // spans all books, not just the active one). Checked before plain
      // Ctrl+F so the Shift variant doesn't fall through to it.
      if (
        (e.ctrlKey || e.metaKey) &&
        e.shiftKey &&
        !e.altKey &&
        (e.key === 'f' || e.key === 'F')
      ) {
        e.preventDefault()
        setGlobalSearchOpen(true)
        return
      }
      // Ctrl/Cmd+F → focus the contact-list search bar AND lift the
      // contact-list zone (the search input lives inside the list pane,
      // so we want the inactive-fade to come off it too — otherwise
      // jumping back to search from the editor leaves the list visually
      // dimmed). Honored from any zone, overrides the browser's
      // native find dialog.
      if (
        (e.ctrlKey || e.metaKey) &&
        !e.shiftKey &&
        !e.altKey &&
        (e.key === 'f' || e.key === 'F')
      ) {
        e.preventDefault()
        setFocusZone('list')
        searchRef.current?.focus()
        searchRef.current?.select()
        return
      }
      // Zone meta-navigation. Ctrl+L / Ctrl+T / Ctrl+E jump straight to
      // a zone; Ctrl+←/→ step through them. Honored even from text
      // fields except Ctrl+←/→, which yield to native word-jump there.
      if ((e.ctrlKey || e.metaKey) && !e.altKey) {
        if (e.key === 'l' || e.key === 'L') {
          e.preventDefault()
          setFocusZone('books')
          return
        }
        if (!e.shiftKey && (e.key === 't' || e.key === 'T')) {
          e.preventDefault()
          setFocusZone('list')
          return
        }
        if (e.key === 'e' || e.key === 'E') {
          e.preventDefault()
          // With a contact selected, Ctrl/Cmd+E goes straight into the
          // editor (the detail pane is always visible here, so focusing it
          // is a weaker action than editing). With nothing selected it
          // keeps its old zone-navigation meaning.
          if (selectedUid) startEdit()
          else setFocusZone('detail')
          return
        }
        if (!typing && e.key === 'ArrowRight') {
          e.preventDefault()
          setFocusZone((z) =>
            z === 'books' ? 'list' : z === 'list' ? 'detail' : z,
          )
          return
        }
        if (!typing && e.key === 'ArrowLeft') {
          e.preventDefault()
          setFocusZone((z) =>
            z === 'detail' ? 'list' : z === 'list' ? 'books' : z,
          )
          return
        }
      }
      if (typing) return
      // Plain ←/→ move between the three panes (address books → contact
      // list → contact card), mirroring the horizontal movement users know
      // from the tasks module. The Ctrl/Cmd variants above still work too.
      if (e.key === 'ArrowLeft' || e.key === 'ArrowRight') {
        e.preventDefault()
        if (e.key === 'ArrowRight') {
          setFocusZone((z) =>
            z === 'books' ? 'list' : z === 'list' ? 'detail' : z,
          )
        } else {
          setFocusZone((z) =>
            z === 'detail' ? 'list' : z === 'list' ? 'books' : z,
          )
        }
        return
      }
      if (e.key === '/') {
        e.preventDefault()
        searchRef.current?.focus()
        return
      }
      if (e.key === 'Enter' && !e.ctrlKey && !e.metaKey && selectedUid) {
        // Enter on the selected contact opens it for editing — matches
        // the user's "Enter opens the detail" mental model (the detail
        // pane is always visible, so "open" = enter edit mode). Ctrl/Cmd
        // +Enter is the editor's "save" and is handled there, so don't
        // re-open an edit on top of it.
        e.preventDefault()
        startEdit()
        return
      }
      if (
        (e.key === 'Delete' || e.key === 'Backspace') &&
        selectedUids.size > 0
      ) {
        e.preventDefault()
        setDeletingUids([...selectedUids])
        return
      }
      if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
        // From the books zone, arrow keys page through address books
        // (mirrors the tasks sidebar). From the list zone (or anywhere
        // else by default), they walk the contact list.
        if (focusZone === 'books') {
          // "All contacts" is the first row, then the real visible books.
          // Folder rows and children inside collapsed folders are not
          // selectable, so they are excluded from the nav list.
          const list = [ALL_BOOKS, ...navigableBookUids]
          e.preventDefault()
          const idx = list.indexOf(activeBook ?? '')
          const delta = e.key === 'ArrowDown' ? 1 : -1
          const next = Math.min(
            list.length - 1,
            Math.max(0, (idx < 0 ? 0 : idx) + delta),
          )
          selectBook(list[next])
          return
        }
        if (filtered.length === 0) return
        e.preventDefault()
        const idx = filtered.findIndex((c) => c.itemUid === selectedUid)
        const delta = e.key === 'ArrowDown' ? 1 : -1
        const next = Math.min(
          filtered.length - 1,
          Math.max(0, (idx < 0 ? 0 : idx) + delta),
        )
        const target = filtered[next].itemUid
        if (e.shiftKey && selectedUid) selectRangeTo(target)
        else selectOnly(target)
      }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [
    mode,
    search,
    selectedUid,
    filtered,
    startCreate,
    startEdit,
    focusZone,
    adjustZoom,
    navigableBookUids,
    activeBook,
    selectBook,
    globalSearchOpen,
    selectedUids,
    selectOnly,
    selectRangeTo,
  ])

  const deletingContacts = deletingUids
    ? (activeContacts ?? []).filter((c) => deletingUids.includes(c.itemUid))
    : []

  return (
    <div className="flex h-full min-h-0 flex-1 bg-bg text-text">
      {/* ---- Address books ---- */}
      <aside
        onMouseDown={() => setFocusZone('books')}
        style={{
          width: booksWidth,
          zoom: zoom.books,
          opacity: focusZone === 'books' ? 1 : inactiveOpacities.sidebar,
        }}
        className={`relative flex shrink-0 flex-col border-r border-border bg-surface ${
          isResizingBooks
            ? 'select-none'
            : 'transition-opacity duration-300 ease-out'
        }`}
      >
        <div className="flex items-center justify-between px-3 py-3">
          <span className="text-xs font-semibold uppercase tracking-wider text-text-faint">
            Address books
          </span>
          <button
            type="button"
            onClick={() => {
              setBookDraft({ mode: 'create' })
              setBookDraftText('')
            }}
            title="New address book"
            aria-label="New address book"
            className="flex h-6 w-6 items-center justify-center rounded-md border border-border text-text-faint transition-colors hover:border-border-strong hover:text-text"
          >
            +
          </button>
        </div>
        <div className="flex-1 overflow-y-auto px-2 pb-2">
          {booksLoading && books.length === 0 && (
            <p className="px-2 py-1 text-xs text-text-faint">Loading…</p>
          )}
          {/* Synthetic "All contacts" row: one scrollable list across
              every address book, with each row labelled by its book. */}
          {books.length > 0 && (
            <div
              role="button"
              tabIndex={0}
              onClick={() => selectBook(ALL_BOOKS)}
              onKeyDown={(e) => {
                if (e.key === 'Enter' || e.key === ' ') {
                  e.preventDefault()
                  selectBook(ALL_BOOKS)
                }
              }}
              className={`mb-0.5 flex w-full cursor-pointer items-center gap-2 rounded-md px-2 py-1.5 text-left text-sm transition-colors ${
                activeBook === ALL_BOOKS
                  ? 'bg-accent-soft text-text'
                  : 'text-text-muted hover:bg-surface-2 hover:text-text'
              }`}
            >
              <span className="min-w-0 flex-1 truncate">{ALL_BOOKS_LABEL}</span>
              {syncing.size > 0 ? (
                <span className="shrink-0 text-[10px] text-text-faint">↻</span>
              ) : (
                <span className="shrink-0 text-[10px] tabular-nums text-text-faint">
                  {allContacts.length}
                </span>
              )}
            </div>
          )}
          {visibleBookRows.map((row) => {
            if (row.type === 'folder') {
              const expanded = !collapsedFolders.has(row.key)
              return (
                <button
                  key={`folder-${row.key}`}
                  type="button"
                  onClick={() => toggleFolder(row.key)}
                  aria-expanded={expanded}
                  title={`${row.label} (${row.children.length})`}
                  className="group mb-0.5 flex w-full items-center gap-1.5 rounded-md px-2 py-1.5 text-left text-sm text-text-muted hover:bg-surface-2 hover:text-text"
                >
                  <span
                    aria-hidden
                    className={`shrink-0 text-[10px] text-text-faint transition-transform ${
                      expanded ? '' : '-rotate-90'
                    }`}
                  >
                    ▾
                  </span>
                  <span className="min-w-0 flex-1 truncate font-medium">
                    {row.label}
                  </span>
                  <span className="shrink-0 text-[10px] tabular-nums text-text-faint">
                    {row.children.length}
                  </span>
                </button>
              )
            }

            const b = row.collection
            const isChild = row.isChild === true
            const rowPad = isChild ? 'pl-5 pr-2' : 'px-2'
            const doRename = bookDraft?.mode === 'rename' && bookDraft.uid === b.uid
            return doRename ? (
              <input
                key={b.uid}
                autoFocus
                value={bookDraftText}
                onChange={(e) => setBookDraftText(e.target.value)}
                onBlur={commitBookDraft}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') commitBookDraft()
                  else if (e.key === 'Escape') {
                    setBookDraft(null)
                    setBookDraftText('')
                  }
                }}
                className={`mb-0.5 w-full rounded-md border border-border bg-surface-2 py-1.5 text-sm text-text outline-none focus:border-border-strong ${rowPad}`}
              />
            ) : (
              // Outer is a div+role rather than a <button> so the pencil
              // can be a real nested <button> (nested buttons are invalid
              // HTML). Enter / Space on the row activates it like a
              // button would.
              <div
                key={b.uid}
                role="button"
                tabIndex={0}
                {...dropPropsForBook(b.uid)}
                onClick={() => selectBook(b.uid)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' || e.key === ' ') {
                    e.preventDefault()
                    selectBook(b.uid)
                  }
                }}
                onContextMenu={(e) => {
                  e.preventDefault()
                  setCtxMenu({
                    x: e.clientX,
                    y: e.clientY,
                    items: [
                      {
                        label: 'Rename',
                        onSelect: () => {
                          setBookDraft({ mode: 'rename', uid: b.uid })
                          setBookDraftText(b.name)
                        },
                      },
                      {
                        label: 'Hide (archive)',
                        onSelect: () => hideBook(b.uid),
                      },
                      {
                        label: 'Delete',
                        danger: true,
                        onSelect: () => setDeletingBook(b),
                      },
                    ],
                  })
                }}
                className={`group mb-0.5 flex w-full cursor-pointer items-center gap-2 rounded-md py-1.5 text-left text-sm transition-colors ${rowPad} ${
                  dragOverBook === b.uid
                    ? 'ring-1 ring-inset ring-accent bg-accent-soft text-text'
                    : b.uid === activeBook
                      ? 'bg-accent-soft text-text'
                      : 'text-text-muted hover:bg-surface-2 hover:text-text'
                }`}
              >
                <span className="min-w-0 flex-1 truncate">
                  {collectionLeafName(b.name)}
                </span>
                {syncing.has(b.uid) && (
                  <span className="text-[10px] text-text-faint">↻</span>
                )}
                {!syncing.has(b.uid) && errorByBook.has(b.uid) && (
                  // Click the warning to re-surface this book's failure
                  // in the main error banner (it can scroll behind newer
                  // ops otherwise). `stopPropagation` so the row's click
                  // doesn't fire underneath us.
                  <button
                    type="button"
                    tabIndex={-1}
                    onClick={(e) => {
                      e.stopPropagation()
                      const msg = errorByBook.get(b.uid)
                      if (msg) setError(`${b.name}: ${msg}`)
                    }}
                    aria-label={`Last sync of ${b.name} failed`}
                    title={errorByBook.get(b.uid)}
                    className="text-[11px] leading-none text-danger hover:text-danger/80"
                  >
                    ⚠
                  </button>
                )}
                {/* Per-book "synced N ago" stamp. Hidden while syncing or
                    on failure (those badges take priority), and faded out
                    on hover so the rename pencil can take its place. */}
                {!syncing.has(b.uid) &&
                  !errorByBook.has(b.uid) &&
                  lastSyncedAt.has(b.uid) && (
                    <span
                      className="shrink-0 text-[10px] tabular-nums text-text-faint transition-opacity group-hover:opacity-0"
                      title={`Synced ${new Date(
                        lastSyncedAt.get(b.uid)!,
                      ).toLocaleString()}`}
                    >
                      {compactSyncAge(lastSyncedAt.get(b.uid)!, nowMs)}
                    </span>
                  )}
                {/* Hover-revealed rename affordance — the right-click
                    "Rename" item still exists; this just makes the
                    feature discoverable without right-clicking. */}
                <button
                  type="button"
                  tabIndex={-1}
                  onClick={(e) => {
                    e.stopPropagation()
                    setBookDraft({ mode: 'rename', uid: b.uid })
                    setBookDraftText(b.name)
                  }}
                  aria-label={`Rename ${b.name}`}
                  title="Rename"
                  className="flex h-5 w-5 shrink-0 items-center justify-center rounded text-text-faint opacity-0 transition-opacity hover:bg-bg/40 hover:text-text group-hover:opacity-100 focus:opacity-100"
                >
                  <svg
                    viewBox="0 0 16 16"
                    className="h-3 w-3"
                    fill="none"
                    stroke="currentColor"
                    strokeWidth="1.5"
                    strokeLinecap="round"
                    strokeLinejoin="round"
                    aria-hidden
                  >
                    <path d="M11 2l3 3-8 8-3.5.5.5-3.5 8-8z" />
                  </svg>
                </button>
              </div>
            )
          })}
          {bookDraft?.mode === 'create' && (
            <input
              autoFocus
              value={bookDraftText}
              placeholder="Address book name"
              onChange={(e) => setBookDraftText(e.target.value)}
              onBlur={commitBookDraft}
              onKeyDown={(e) => {
                if (e.key === 'Enter') commitBookDraft()
                else if (e.key === 'Escape') {
                  setBookDraft(null)
                  setBookDraftText('')
                }
              }}
              className="mb-0.5 w-full rounded-md border border-border bg-surface-2 px-2 py-1.5 text-sm text-text outline-none placeholder:text-text-faint focus:border-border-strong"
            />
          )}
          {!booksLoading && books.length === 0 && !bookDraft && (
            <p className="px-2 py-1 text-xs text-text-faint">
              No address books yet.
            </p>
          )}

          {/* Collapsed "Hidden" group — archived books kept out of the
              way. Click the header to expand; each row right-clicks to
              Show (unhide), and is dimmed + still selectable while open. */}
          {hiddenBooksList.length > 0 && (
            <div className="mt-1 border-t border-border/60 pt-1">
              <button
                type="button"
                onClick={() => setShowHiddenBooks((v) => !v)}
                className="flex w-full items-center gap-1 rounded px-2 py-1 text-left text-[11px] uppercase tracking-wide text-text-faint hover:bg-surface-2 hover:text-text-muted"
              >
                <span className="shrink-0">{showHiddenBooks ? '▾' : '▸'}</span>
                <span className="flex-1">Hidden</span>
                <span className="shrink-0 tabular-nums">
                  {hiddenBooksList.length}
                </span>
              </button>
              {showHiddenBooks &&
                hiddenBookRows.map((row) => {
                  if (row.type === 'folder') {
                    const expanded = !collapsedFolders.has(row.key)
                    return (
                      <button
                        key={`folder-${row.key}`}
                        type="button"
                        onClick={() => toggleFolder(row.key)}
                        aria-expanded={expanded}
                        title={`${row.label} (${row.children.length})`}
                        className="group mb-0.5 flex w-full items-center gap-1.5 rounded-md px-2 py-1.5 text-left text-sm text-text-faint hover:bg-surface-2 hover:text-text-muted"
                      >
                        <span
                          aria-hidden
                          className={`shrink-0 text-[10px] transition-transform ${
                            expanded ? '' : '-rotate-90'
                          }`}
                        >
                          ▾
                        </span>
                        <span className="min-w-0 flex-1 truncate font-medium">
                          {row.label}
                        </span>
                        <span className="shrink-0 text-[10px] tabular-nums">
                          {row.children.length}
                        </span>
                      </button>
                    )
                  }

                  const b = row.collection
                  const isChild = row.isChild === true
                  const rowPad = isChild ? 'pl-5 pr-2' : 'px-2'
                  return (
                    <div
                      key={b.uid}
                      role="button"
                      tabIndex={0}
                      {...dropPropsForBook(b.uid)}
                      onClick={() => selectBook(b.uid)}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter' || e.key === ' ') {
                          e.preventDefault()
                          selectBook(b.uid)
                        }
                      }}
                    onContextMenu={(e) => {
                      e.preventDefault()
                      setCtxMenu({
                        x: e.clientX,
                        y: e.clientY,
                        items: [
                          {
                            label: 'Show (unarchive)',
                            onSelect: () => toggleBookHidden(b.uid),
                          },
                          {
                            label: 'Rename',
                            onSelect: () => {
                              setBookDraft({ mode: 'rename', uid: b.uid })
                              setBookDraftText(b.name)
                            },
                          },
                          {
                            label: 'Delete',
                            danger: true,
                            onSelect: () => setDeletingBook(b),
                          },
                        ],
                      })
                    }}
                    className={`group mb-0.5 flex w-full cursor-pointer items-center gap-2 rounded-md py-1.5 text-left text-sm text-text-faint transition-colors hover:bg-surface-2 ${rowPad} ${
                      dragOverBook === b.uid
                        ? 'ring-1 ring-inset ring-accent bg-accent-soft'
                        : b.uid === activeBook
                          ? 'bg-accent-soft'
                          : ''
                    }`}
                  >
                    <span className="min-w-0 flex-1 truncate">
                      {collectionLeafName(b.name)}
                    </span>
                    <button
                      type="button"
                      tabIndex={-1}
                      onClick={(e) => {
                        e.stopPropagation()
                        toggleBookHidden(b.uid)
                      }}
                      aria-label={`Unarchive ${b.name}`}
                      title="Show (unarchive)"
                      className="shrink-0 px-1 text-[11px] text-text-faint opacity-0 transition-opacity hover:text-text group-hover:opacity-100 focus:opacity-100"
                    >
                      ↩
                    </button>
                  </div>
                )})}
            </div>
          )}
        </div>
        {/* Drag handle: 1.5px wide accent strip on the right edge,
            visible on hover and while resizing. Stops the row's own
            onMouseDown→setFocusZone from firing during a drag. */}
        <div
          role="separator"
          aria-orientation="vertical"
          aria-label="Resize address books"
          onMouseDown={(e) => {
            e.stopPropagation()
            handleBooksResizeStart(e)
          }}
          className="group absolute inset-y-0 right-0 z-10 w-2 cursor-ew-resize"
        >
          <div
            className={`mx-auto h-full w-px transition-colors ${
              isResizingBooks
                ? 'bg-accent'
                : 'bg-transparent group-hover:bg-accent/40'
            }`}
          />
        </div>
      </aside>

      {/* ---- Contact list ---- */}
      <div
        onMouseDown={() => setFocusZone('list')}
        onContextMenu={(e) => {
          // Contact rows, buttons and the search input handle their own
          // right-click (row menu / native copy-paste); this covers the
          // rest of the list pane with list-level actions.
          const t = e.target as HTMLElement
          if (t.closest('button, input, textarea, [role="button"]')) return
          e.preventDefault()
          setFocusZone('list')
          setCtxMenu({
            x: e.clientX,
            y: e.clientY,
            items: [
              {
                label: 'New contact',
                disabled: !activeBook || isAllBooks,
                onSelect: startCreate,
              },
              {
                label: 'Search contacts',
                onSelect: () => {
                  setFocusZone('list')
                  searchRef.current?.focus()
                  searchRef.current?.select()
                },
              },
              {
                label: 'Search all address books…',
                onSelect: () => setGlobalSearchOpen(true),
              },
              {
                label: 'Sync all',
                onSelect: () => void syncAllBooks(),
              },
            ],
          })
        }}
        style={{
          width: listWidth,
          zoom: zoom.list,
          opacity: focusZone === 'list' ? 1 : inactiveOpacities.middle,
        }}
        className={`relative flex shrink-0 flex-col border-r border-border bg-surface ${
          isResizingList
            ? 'select-none'
            : 'transition-opacity duration-300 ease-out'
        }`}
      >
        <div className="flex items-center gap-2 px-3 py-3">
          <input
            ref={searchRef}
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            onKeyDown={(e) => {
              if (e.key !== 'Enter') return
              // Enter drops out of the search box into the contact items:
              // land on the current selection if it's still a match, else
              // the top result, then blur so arrow-nav / a second Enter
              // (which opens the editor) take over.
              e.preventDefault()
              const stillVisible =
                selectedUid != null &&
                filtered.some((c) => c.itemUid === selectedUid)
              if (!stillVisible && filtered[0]) {
                selectOnly(filtered[0].itemUid)
              }
              searchRef.current?.blur()
              setFocusZone('list')
            }}
            placeholder="Search contacts…"
            className="min-w-0 flex-1 rounded-md border border-border bg-surface-2 px-2 py-1.5 text-sm text-text outline-none placeholder:text-text-faint focus:border-border-strong"
          />
          <button
            type="button"
            onClick={() => {
              if (!activeBook) return
              if (isAllBooks) void syncAllBooks()
              else void syncBook(activeBook)
            }}
            disabled={
              !activeBook ||
              (isAllBooks ? syncing.size > 0 : syncing.has(activeBook))
            }
            title={
              isAllBooks ? 'Sync all address books' : 'Sync this address book'
            }
            aria-label="Sync"
            className="flex h-8 w-8 shrink-0 items-center justify-center rounded-md border border-border text-text-faint transition-colors hover:border-border-strong hover:text-text disabled:opacity-40"
          >
            ↻
          </button>
          <button
            type="button"
            onClick={() => void syncAllBooks()}
            disabled={books.length === 0 || syncing.size > 0}
            title={
              syncing.size > 0
                ? `Syncing ${syncing.size} book${syncing.size === 1 ? '' : 's'}…`
                : 'Sync all address books'
            }
            aria-label="Sync all address books"
            className="flex h-8 shrink-0 items-center justify-center gap-0.5 rounded-md border border-border px-2 text-text-faint transition-colors hover:border-border-strong hover:text-text disabled:opacity-40"
          >
            <svg
              viewBox="0 0 16 16"
              className={`h-4 w-4 ${syncing.size > 0 ? 'animate-spin' : ''}`}
              fill="none"
              stroke="currentColor"
              strokeWidth="1.5"
              strokeLinecap="round"
              strokeLinejoin="round"
              aria-hidden
            >
              <path d="M13.5 8a5.5 5.5 0 1 1-1.6-3.9" />
              <path d="M13.5 2.5v3h-3" />
            </svg>
            {syncing.size > 0 && (
              <span className="text-[10px] tabular-nums">{syncing.size}</span>
            )}
          </button>
          <button
            type="button"
            onClick={startCreate}
            disabled={!activeBook || isAllBooks}
            title={
              isAllBooks
                ? 'Pick an address book to add a contact'
                : 'New contact (Ctrl+N)'
            }
            aria-label="New contact"
            className="flex h-8 w-8 shrink-0 items-center justify-center rounded-md bg-accent text-bg transition-opacity hover:opacity-90 disabled:opacity-40"
          >
            +
          </button>
          <div className="relative">
            <button
              type="button"
              onClick={() => setSettingsOpen((o) => !o)}
              aria-label="Contacts settings"
              aria-expanded={settingsOpen}
              title="Settings"
              className="flex h-8 w-8 shrink-0 items-center justify-center rounded-md border border-border text-text-faint transition-colors hover:border-border-strong hover:text-text"
            >
              <svg
                viewBox="0 0 16 16"
                className="h-4 w-4"
                fill="none"
                stroke="currentColor"
                strokeWidth="1.4"
                strokeLinecap="round"
                strokeLinejoin="round"
                aria-hidden
              >
                <circle cx="8" cy="8" r="2.2" />
                <path d="M8 1.5v2M8 12.5v2M14.5 8h-2M3.5 8h-2M12.6 3.4l-1.4 1.4M4.8 11.2l-1.4 1.4M12.6 12.6l-1.4-1.4M4.8 4.8L3.4 3.4" />
              </svg>
            </button>
            {settingsOpen && (
              <ContactsSettingsPopover
                booksZoomPct={Math.round(zoom.books * 100)}
                onBooksZoom={(d) => adjustZoom('books', d)}
                listZoomPct={Math.round(zoom.list * 100)}
                onListZoom={(d) => adjustZoom('list', d)}
                detailZoomPct={Math.round(zoom.detail * 100)}
                onDetailZoom={(d) => adjustZoom('detail', d)}
                activeSyncMin={activeSyncMin}
                activeSyncOptions={CONTACTS_ACTIVE_SYNC_OPTIONS}
                onSetActiveSync={setActiveSyncMin}
                bgSyncMin={bgSyncMin}
                bgSyncOptions={CONTACTS_BG_SYNC_OPTIONS}
                onSetBgSync={setBgSyncMin}
                switchFreshMin={switchFreshMin}
                switchFreshOptions={CONTACTS_SWITCH_FRESH_OPTIONS}
                onSetSwitchFresh={setSwitchFreshMin}
                booksSortReverse={booksSortReverse}
                onToggleBooksSortReverse={() =>
                  setBooksSortReverse(!booksSortReverse)
                }
                contactsSortAxis={contactsSortAxis}
                onSetContactsSortAxis={setContactsSortAxis}
                contactsSortReverse={contactsSortReverse}
                onToggleContactsSortReverse={() =>
                  setContactsSortReverse(!contactsSortReverse)
                }
                showGroups={!hideGroups}
                onToggleShowGroups={toggleHideGroups}
                onLogout={handleLogout}
                onClose={() => setSettingsOpen(false)}
              />
            )}
          </div>
        </div>
        <div className="border-b border-border px-3 pb-2 text-[11px] text-text-faint">
          {filtered.length} contact{filtered.length === 1 ? '' : 's'}
          {search && activeContacts ? ` of ${activeContacts.length}` : ''}
          {selectedUids.size > 1 && (
            <span className="text-accent"> · {selectedUids.size} selected</span>
          )}
          {activeBook && (
            <>
              {' · '}
              {isAllBooks ? (
                syncing.size > 0 ? (
                  <span className="text-text-muted">Syncing…</span>
                ) : oldestBookSync !== null ? (
                  <span title="Oldest successful sync across address books">
                    Synced{' '}
                    {new Date(oldestBookSync).toLocaleTimeString([], {
                      hour: '2-digit',
                      minute: '2-digit',
                    })}
                  </span>
                ) : (
                  <span>Never synced</span>
                )
              ) : syncing.has(activeBook) ? (
                <span className="text-text-muted">Syncing…</span>
              ) : lastSyncedAt.has(activeBook) ? (
                <span title="Last successful sync">
                  Synced{' '}
                  {new Date(lastSyncedAt.get(activeBook)!).toLocaleTimeString(
                    [],
                    { hour: '2-digit', minute: '2-digit' },
                  )}
                </span>
              ) : (
                <span>Never synced</span>
              )}
            </>
          )}
          {(() => {
            // Global tally across all books: "N syncing" and "N failed"
            // suffixes so a stale background sync or a failure on a
            // non-active book is visible without having to click into
            // it. Each chip uses a colour that matches its severity.
            const syncingCount = syncing.size
            const failedCount = errorByBook.size
            const otherSyncing = isAllBooks
              ? 0
              : activeBook && syncing.has(activeBook)
                ? syncingCount - 1
                : syncingCount
            return (
              <>
                {otherSyncing > 0 && (
                  <>
                    {' · '}
                    <span className="text-text-muted">
                      Syncing {otherSyncing} other{otherSyncing === 1 ? '' : 's'}…
                    </span>
                  </>
                )}
                {failedCount > 0 && (
                  <>
                    {' · '}
                    <span
                      className="text-danger"
                      title="Click a book's ⚠ icon for the failure message"
                    >
                      {failedCount} failed
                    </span>
                  </>
                )}
              </>
            )
          })()}
        </div>
        <ul className="flex-1 overflow-y-auto py-1">
          {filtered.map((it) => (
            <li key={it.itemUid}>
              <button
                type="button"
                draggable
                onDragStart={(e) => {
                  // Drag the whole selection when the grabbed row is part
                  // of it; otherwise select and drag just that row.
                  const inSelection = selectedUids.has(it.itemUid)
                  const uids = inSelection ? [...selectedUids] : [it.itemUid]
                  if (!inSelection) selectOnly(it.itemUid)
                  setDraggingContactUids(uids)
                  // text/plain payload so the drag has data; the move
                  // itself reads draggingContactUids on drop.
                  e.dataTransfer.setData('text/plain', uids.join('\n'))
                  e.dataTransfer.effectAllowed = 'move'
                }}
                onDragEnd={() => {
                  setDraggingContactUids([])
                  setDragOverBook(null)
                }}
                onClick={(e) => {
                  setMode('view')
                  if (e.shiftKey) selectRangeTo(it.itemUid)
                  else if (e.ctrlKey || e.metaKey) toggleSelected(it.itemUid)
                  else selectOnly(it.itemUid)
                }}
                onContextMenu={(e) => {
                  e.preventDefault()
                  setMode('view')
                  // Right-clicking inside the selection acts on the whole
                  // selection; outside it acts on the clicked contact.
                  const group = selectedUids.has(it.itemUid)
                    ? [...selectedUids]
                    : [it.itemUid]
                  if (!selectedUids.has(it.itemUid)) selectOnly(it.itemUid)
                  const ownBook = bookUidByContact.get(it.itemUid)
                  const targets = books.filter(
                    (b) =>
                      b.uid !== activeBook &&
                      // In "All contacts" a single row can't be moved to its
                      // own book; multi-book selections still see every book.
                      (!isAllBooks || group.length > 1 || b.uid !== ownBook),
                  )
                  const moveItems =
                    targets.length > 0
                      ? targets.map((b) => ({
                          label:
                            group.length > 1
                              ? `Move ${group.length} contacts to “${b.name}”${
                                  hiddenBooks.has(b.uid) ? ' (archived)' : ''
                                }`
                              : `Move to “${b.name}”${
                                  hiddenBooks.has(b.uid) ? ' (archived)' : ''
                                }`,
                          onSelect: () => void handleMoveContacts(group, b.uid),
                        }))
                      : [
                          {
                            label: 'Move to… (create another book first)',
                            disabled: true,
                            onSelect: () => {},
                          },
                        ]
                  setCtxMenu({
                    x: e.clientX,
                    y: e.clientY,
                    items: [
                      ...moveItems,
                      {
                        label:
                          group.length > 1
                            ? `Delete ${group.length} contacts`
                            : 'Delete',
                        danger: true,
                        onSelect: () => setDeletingUids(group),
                      },
                    ],
                  })
                }}
                className={`flex w-full items-start gap-2.5 px-3 py-2 text-left transition-colors ${
                  selectedUids.has(it.itemUid) && mode === 'view'
                    ? 'bg-accent-soft'
                    : 'hover:bg-surface-2'
                }`}
              >
                <Avatar card={it.card} size={36} />
                {/* Up to three rows — name, then org/title, then a
                    compact email · phone line — using the list pane's
                    spare vertical/horizontal space instead of dropping
                    everything past the first chip. Lines are skipped
                    when their underlying field is empty, so a bare
                    contact (FN only) still renders as a compact row. */}
                <span className="min-w-0 flex-1 space-y-0.5">
                  <span className="block truncate text-sm text-text">
                    {it.card.fn || '(no name)'}
                  </span>
                  {(it.card.org || it.card.title) && (
                    <span className="block truncate text-xs text-text-muted">
                      {it.card.org || it.card.title}
                    </span>
                  )}
                  {(it.card.emails[0] || it.card.phones[0]) && (
                    <span className="block truncate text-[11px] text-text-faint">
                      {[
                        it.card.emails[0]?.value,
                        it.card.phones[0]?.value,
                      ]
                        .filter(Boolean)
                        .join(' · ')}
                    </span>
                  )}
                  {isAllBooks && (
                    <span className="block truncate text-[10px] text-text-faint/80">
                      {bookNameByUid.get(
                        bookUidByContact.get(it.itemUid) ?? '',
                      ) ?? 'Unknown list'}
                    </span>
                  )}
                </span>
              </button>
            </li>
          ))}
          {isAllBooks && booksLoading && books.length === 0 ? (
            <li className="px-3 py-6 text-center text-xs text-text-faint">
              Loading contacts…
            </li>
          ) : activeContacts && filtered.length === 0 ? (
            <li className="px-3 py-6 text-center text-xs text-text-faint">
              {search
                ? 'No contacts match your search.'
                : isAllBooks
                  ? 'No contacts in any address book.'
                  : activeBook
                    ? 'No contacts yet — press + to add one.'
                    : 'Select an address book.'}
            </li>
          ) : !activeContacts && activeBook ? (
            <li className="px-3 py-6 text-center text-xs text-text-faint">
              Loading contacts…
            </li>
          ) : null}
        </ul>
        <div
          role="separator"
          aria-orientation="vertical"
          aria-label="Resize contact list"
          onMouseDown={(e) => {
            e.stopPropagation()
            handleListResizeStart(e)
          }}
          className="group absolute inset-y-0 right-0 z-10 w-2 cursor-ew-resize"
        >
          <div
            className={`mx-auto h-full w-px transition-colors ${
              isResizingList
                ? 'bg-accent'
                : 'bg-transparent group-hover:bg-accent/40'
            }`}
          />
        </div>
      </div>

      {/* ---- Detail / editor ---- */}
      <section
        ref={detailRef}
        tabIndex={-1}
        onMouseDown={() => setFocusZone('detail')}
        style={{
          zoom: zoom.detail,
          opacity: focusZone === 'detail' ? 1 : inactiveOpacities.detail,
        }}
        className="flex min-w-0 flex-1 flex-col bg-bg outline-none transition-opacity duration-300 ease-out"
      >
        {error && (
          <div className="flex items-center justify-between gap-2 border-b border-danger/40 bg-danger/10 px-4 py-2 text-xs text-text-muted">
            <span>{error}</span>
            <button
              type="button"
              onClick={() => setError(null)}
              className="shrink-0 text-text-faint hover:text-text"
            >
              ×
            </button>
          </div>
        )}
        <div className="min-h-0 flex-1">
          {(mode === 'edit' || mode === 'create') && editorSeed ? (
            <ContactEditor
              key={editorKey}
              initial={editorSeed}
              isNew={mode === 'create'}
              saving={savingContact}
              onSave={handleSaveContact}
              onCancel={() => setMode('view')}
              knownCategories={knownCategories}
            />
          ) : selectedItem ? (
            <div className="flex h-full flex-col">
              {isAllBooks && selectedBookName && (
                <div className="shrink-0 border-b border-border px-4 py-1.5 text-[11px] text-text-faint">
                  In{' '}
                  <span className="text-text-muted">{selectedBookName}</span>
                </div>
              )}
              <div className="min-h-0 flex-1">
                <ContactCard
                  card={selectedItem.card}
                  pending={false}
                  onEdit={startEdit}
                  onDelete={() => setDeletingUids([selectedItem.itemUid])}
                  resolveRelated={resolveRelated}
                  onOpenContact={openContact}
                />
              </div>
            </div>
          ) : (
            <div className="flex h-full flex-col items-center justify-center gap-4 px-6 text-center text-sm text-text-faint">
              <p>
                {isAllBooks ? (
                  'Select a contact to view it, or pick an address book in the sidebar to add one.'
                ) : (
                  <>
                    Select a contact to view it, or press{' '}
                    <kbd>Ctrl</kbd>+<kbd>N</kbd> for a new one.
                  </>
                )}
              </p>
              <Hint id="contacts.empty-detail-keyboard" variant="card">
                <kbd className="font-mono">/</kbd> to search ·{' '}
                <kbd className="font-mono">←</kbd>/
                <kbd className="font-mono">→</kbd> to move between panes.
              </Hint>
            </div>
          )}
        </div>
      </section>

      {ctxMenu && (
        <ContextMenu menu={ctxMenu} onClose={() => setCtxMenu(null)} />
      )}
      {deletingUids && deletingUids.length > 0 && (
        <ConfirmModal
          title={
            deletingUids.length > 1
              ? `Delete ${deletingUids.length} contacts?`
              : 'Delete contact?'
          }
          body={
            deletingUids.length > 1
              ? `${deletingUids.length} contacts will be permanently removed from ${
                  isAllBooks ? 'their address books' : 'this address book'
                }.`
              : `"${deletingContacts[0]?.card.fn ?? 'This contact'}" will be permanently removed from ${
                  isAllBooks && selectedBookName
                    ? `“${selectedBookName}”`
                    : 'this address book'
                }.`
          }
          confirmLabel="Delete"
          destructive
          onConfirm={confirmDeleteContact}
          onCancel={() => setDeletingUids(null)}
        />
      )}
      {deletingBook && (
        <ConfirmModal
          title="Delete address book?"
          body={`"${deletingBook.name}" and all of its contacts will be removed.`}
          confirmLabel="Delete"
          destructive
          onConfirm={confirmDeleteBook}
          onCancel={() => setDeletingBook(null)}
        />
      )}
      {globalSearchOpen && (
        <ContactSearchModal
          contactsByBook={contactsByBook}
          books={books}
          onRequestSyncAll={syncAllBooks}
          onPick={(bookUid, itemUid) => {
            setGlobalSearchOpen(false)
            setFocusZone('detail')
            setJumpTarget({ bookUid, itemUid })
          }}
          onClose={() => setGlobalSearchOpen(false)}
        />
      )}
    </div>
  )
}
