// Shared collection-folder preferences. Tasks, Calendar, and Contacts all
// derive their sidebar folders from CollectionInfo.name using a configurable
// delimiter and a toggle for how a trailing delimiter (e.g. "Work::") is shown.
// Writers persist first, then dispatch a custom event so every mounted
// useCollectionPreferences() hook re-reads and stays live.

const DELIMITER_KEY = 'ete-sthetic.collections.delimiter'
const EMPTY_LEAF_MODE_KEY = 'ete-sthetic.collections.emptyLeafMode'

export const DEFAULT_COLLECTION_DELIMITER = '::'
export const COLLECTION_PREFERENCES_CHANGED_EVENT =
  'ete-sthetic:collection-preferences-changed'

export type CollectionEmptyLeafMode = 'main' | 'legacy'

export interface CollectionFolderPrefs {
  delimiter: string
  emptyLeafMode: CollectionEmptyLeafMode
}

export const DEFAULT_COLLECTION_FOLDER_PREFS: CollectionFolderPrefs = {
  delimiter: DEFAULT_COLLECTION_DELIMITER,
  emptyLeafMode: 'main',
}

export function isValidCollectionDelimiter(value: unknown): value is string {
  return typeof value === 'string' && value.trim().length > 0
}

export function sanitizeCollectionDelimiter(value: string): string | null {
  const trimmed = value.trim()
  return trimmed.length > 0 ? trimmed : null
}

export function readCollectionDelimiter(): string {
  try {
    const raw = localStorage.getItem(DELIMITER_KEY)
    if (raw !== null && isValidCollectionDelimiter(raw)) return raw.trim()
  } catch {
    // not fatal
  }
  return DEFAULT_COLLECTION_DELIMITER
}

export function readCollectionEmptyLeafMode(): CollectionEmptyLeafMode {
  try {
    const raw = localStorage.getItem(EMPTY_LEAF_MODE_KEY)
    if (raw === 'main' || raw === 'legacy') return raw
  } catch {
    // not fatal
  }
  return 'main'
}

export function readCollectionFolderPrefs(): CollectionFolderPrefs {
  return {
    delimiter: readCollectionDelimiter(),
    emptyLeafMode: readCollectionEmptyLeafMode(),
  }
}

export function writeCollectionDelimiter(value: string): string | null {
  const next = sanitizeCollectionDelimiter(value)
  if (next === null) return null
  try {
    localStorage.setItem(DELIMITER_KEY, next)
  } catch {
    // not fatal
  }
  dispatchCollectionPreferencesChanged()
  return next
}

export function writeCollectionEmptyLeafMode(
  mode: CollectionEmptyLeafMode,
): void {
  try {
    localStorage.setItem(EMPTY_LEAF_MODE_KEY, mode)
  } catch {
    // not fatal
  }
  dispatchCollectionPreferencesChanged()
}

export function dispatchCollectionPreferencesChanged(): void {
  try {
    window.dispatchEvent(
      new CustomEvent(COLLECTION_PREFERENCES_CHANGED_EVENT),
    )
  } catch {
    // not fatal
  }
}
