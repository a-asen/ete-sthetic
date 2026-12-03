import type { CollectionInfo } from '../types'
import {
  DEFAULT_COLLECTION_FOLDER_PREFS,
  type CollectionFolderPrefs,
} from './collectionPreferences'

// Virtual collection folders are derived from CollectionInfo.name using a
// configurable delimiter (default '::'). They are a pure sidebar rendering
// convention: there is no parent collection, no server-side folder entity,
// and no change to the stored VTODO/VEVENT/vCard data. Raw full names are
// preserved for all server operations; only the displayed label is split into
// folder + leaf.
//
// Rules:
// - Split on the FIRST delimiter only; the leaf may contain further delimiters.
// - Both folder and leaf are trimmed for grouping/display. If the folder side
//   is empty after trimming, the name is treated as an ordinary ungrouped
//   collection (this also covers leading-delimiter names like '::General').
// - A trailing delimiter (empty leaf) is treated differently based on the
//   user's preference: in 'main' mode it becomes a grouped child labelled
//   'Main' under the folder; in 'legacy' mode it stays an ungrouped collection.
// - Grouping is case-insensitive; the first encountered casing wins for the
//   folder label, independently of whether the first row is a Main leaf.
// - Children preserve their input order: any synthetic 'Main' leaves (empty
//   trailing delimiter) are pinned to the top of the folder in their input
//   order, followed by all other leaves in their input order.
// - One level only: there are no nested folders.

export type FolderRow =
  | { type: 'folder'; key: string; label: string; children: CollectionInfo[] }
  | { type: 'collection'; collection: CollectionInfo; isChild?: boolean }

export interface ParsedFolderName {
  folder: string | null
  leaf: string
  isGrouped: boolean
  isMainLeaf: boolean
}

export const MAIN_LEAF_LABEL = 'Main'

function getPrefs(
  prefs?: Partial<CollectionFolderPrefs>,
): CollectionFolderPrefs {
  return {
    delimiter: prefs?.delimiter ?? DEFAULT_COLLECTION_FOLDER_PREFS.delimiter,
    emptyLeafMode:
      prefs?.emptyLeafMode ?? DEFAULT_COLLECTION_FOLDER_PREFS.emptyLeafMode,
  }
}

export function parseCollectionFolder(
  name: string,
  prefs?: Partial<CollectionFolderPrefs>,
): ParsedFolderName {
  const { delimiter, emptyLeafMode } = getPrefs(prefs)
  const idx = name.indexOf(delimiter)
  if (idx === -1) {
    return { folder: null, leaf: name, isGrouped: false, isMainLeaf: false }
  }
  const folder = name.slice(0, idx).trim()
  const rawLeaf = name.slice(idx + delimiter.length)
  const leaf = rawLeaf.trim()

  if (!folder) {
    // Leading delimiter or empty folder side: treat the whole raw name as a
    // standalone, ungrouped collection.
    return { folder: null, leaf: name, isGrouped: false, isMainLeaf: false }
  }

  if (leaf === '') {
    if (emptyLeafMode === 'main') {
      // Work:: becomes the synthetic 'Main' child of the Work folder.
      return {
        folder,
        leaf: MAIN_LEAF_LABEL,
        isGrouped: true,
        isMainLeaf: true,
      }
    }
    // Legacy mode: trailing delimiter is an ordinary ungrouped collection.
    return { folder: null, leaf: name, isGrouped: false, isMainLeaf: false }
  }

  return { folder, leaf, isGrouped: true, isMainLeaf: false }
}

export function folderKey(
  name: string,
  prefs?: Partial<CollectionFolderPrefs>,
): string {
  const parsed = parseCollectionFolder(name, prefs)
  if (!parsed.isGrouped || !parsed.folder) return ''
  return parsed.folder.toLowerCase()
}

export function collectionLeafName(
  name: string,
  prefs?: Partial<CollectionFolderPrefs>,
): string {
  return parseCollectionFolder(name, prefs).leaf
}

export function isMainLeafName(
  name: string,
  prefs?: Partial<CollectionFolderPrefs>,
): boolean {
  return parseCollectionFolder(name, prefs).isMainLeaf
}

interface Group {
  label: string
  // Synthetic Main leaves (empty trailing delimiter) in input order.
  mains: CollectionInfo[]
  // Non-Main leaves in input order.
  others: CollectionInfo[]
}

export function buildFolderRows(
  collections: CollectionInfo[] | null | undefined,
  collapsed: Set<string>,
  forceExpanded = false,
  prefs?: Partial<CollectionFolderPrefs>,
): FolderRow[] {
  if (!collections || collections.length === 0) return []

  // First pass: collect groups preserving first-seen order and first-seen
  // folder casing. Main leaves are collected separately so they can be pinned
  // to the top while keeping their input order relative to each other.
  const groups = new Map<string, Group>()

  for (const c of collections) {
    const parsed = parseCollectionFolder(c.name, prefs)
    if (!parsed.isGrouped || !parsed.folder) continue
    const key = parsed.folder.toLowerCase()
    const isMain = parsed.isMainLeaf
    const existing = groups.get(key)
    if (!existing) {
      groups.set(key, {
        label: parsed.folder,
        mains: isMain ? [c] : [],
        others: isMain ? [] : [c],
      })
    } else {
      if (isMain) existing.mains.push(c)
      else existing.others.push(c)
    }
  }

  // Second pass: build a top-level sequence of either an ungrouped collection
  // or the folder at the first child's position. This keeps all folder
  // children contiguous under the folder while preserving relative order.
  const emittedGroups = new Set<string>()
  const rows: FolderRow[] = []

  for (const c of collections) {
    const key = folderKey(c.name, prefs)
    if (!key) {
      rows.push({ type: 'collection', collection: c })
      continue
    }
    if (emittedGroups.has(key)) continue
    emittedGroups.add(key)
    const group = groups.get(key)!
    const children = [...group.mains, ...group.others]
    rows.push({ type: 'folder', key, label: group.label, children })
    for (const child of children) {
      if (forceExpanded || !collapsed.has(key)) {
        rows.push({ type: 'collection', collection: child, isChild: true })
      }
    }
  }

  return rows
}

export function readCollapsedSet(key: string): Set<string> {
  try {
    const raw = localStorage.getItem(key)
    if (!raw) return new Set()
    const parsed = JSON.parse(raw) as unknown
    if (Array.isArray(parsed)) {
      return new Set(parsed.filter((x): x is string => typeof x === 'string'))
    }
  } catch {
    // best-effort
  }
  return new Set()
}

export function writeCollapsedSet(key: string, set: Set<string>): void {
  try {
    localStorage.setItem(key, JSON.stringify([...set]))
  } catch {
    // best-effort
  }
}

export function toggleCollapsed(set: Set<string>, key: string): Set<string> {
  const next = new Set(set)
  if (next.has(key)) next.delete(key)
  else next.add(key)
  return next
}
