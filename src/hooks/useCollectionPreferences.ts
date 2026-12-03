import { useCallback, useEffect, useState } from 'react'
import {
  COLLECTION_PREFERENCES_CHANGED_EVENT,
  type CollectionEmptyLeafMode,
  readCollectionFolderPrefs,
  writeCollectionDelimiter,
  writeCollectionEmptyLeafMode,
} from '../services/collectionPreferences'

export interface CollectionPreferences {
  delimiter: string
  emptyLeafMode: CollectionEmptyLeafMode
  setDelimiter: (value: string) => string | null
  setEmptyLeafMode: (mode: CollectionEmptyLeafMode) => void
}

export function useCollectionPreferences(): CollectionPreferences {
  const [prefs, setPrefs] = useState(readCollectionFolderPrefs)

  useEffect(() => {
    const refresh = () => setPrefs(readCollectionFolderPrefs())
    window.addEventListener(COLLECTION_PREFERENCES_CHANGED_EVENT, refresh)
    return () =>
      window.removeEventListener(COLLECTION_PREFERENCES_CHANGED_EVENT, refresh)
  }, [])

  const setDelimiter = useCallback((value: string) => {
    const next = writeCollectionDelimiter(value)
    if (next !== null) {
      setPrefs((prev) => ({ ...prev, delimiter: next }))
    }
    return next
  }, [])

  const setEmptyLeafMode = useCallback((mode: CollectionEmptyLeafMode) => {
    writeCollectionEmptyLeafMode(mode)
    setPrefs((prev) => ({ ...prev, emptyLeafMode: mode }))
  }, [])

  return {
    delimiter: prefs.delimiter,
    emptyLeafMode: prefs.emptyLeafMode,
    setDelimiter,
    setEmptyLeafMode,
  }
}
