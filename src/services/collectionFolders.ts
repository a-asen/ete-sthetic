import type { CollectionInfo } from '../types'

// Virtual collection folders are derived from CollectionInfo.name using the
// '::' delimiter. They are a pure sidebar rendering convention: there is no
// parent collection, no server-side folder entity, and no change to the
// stored VTODO/VEVENT/vCard data. Raw full names are preserved for all server
// operations; only the displayed label is split into folder + leaf.
//
// Rules:
// - Split on the FIRST '::' only; the leaf may contain further '::'.
// - Both folder and leaf are trimmed for grouping/display. If either side is
//   empty after trimming, the name is treated as an ordinary ungrouped collection.
// - Grouping is case-insensitive; the first encountered casing wins for the
//   folder label.
// - Children preserve their input order. A folder appears at its first child's
//   position, with every child kept contiguous beneath it.
// - One level only: there are no nested folders.

export type FolderRow =
  | { type: 'folder'; key: string; label: string; children: CollectionInfo[] }
  | { type: 'collection'; collection: CollectionInfo; isChild?: boolean }

export interface ParsedFolderName {
  folder: string | null
  leaf: string
  isGrouped: boolean
}

const DELIMITER = '::'

export function parseCollectionFolder(name: string): ParsedFolderName {
  const idx = name.indexOf(DELIMITER)
  if (idx === -1) {
    return { folder: null, leaf: name, isGrouped: false }
  }
  const folder = name.slice(0, idx).trim()
  const leaf = name.slice(idx + DELIMITER.length).trim()
  if (!folder || !leaf) {
    // Malformed split: treat the whole raw name as a standalone collection.
    return { folder: null, leaf: name, isGrouped: false }
  }
  return { folder, leaf, isGrouped: true }
}

export function folderKey(name: string): string {
  const parsed = parseCollectionFolder(name)
  if (!parsed.isGrouped || !parsed.folder) return ''
  return parsed.folder.toLowerCase()
}

export function collectionLeafName(name: string): string {
  return parseCollectionFolder(name).leaf
}

export function buildFolderRows(
  collections: CollectionInfo[] | null | undefined,
  collapsed: Set<string>,
  forceExpanded = false,
): FolderRow[] {
  if (!collections || collections.length === 0) return []

  // First pass: collect groups preserving first-seen order.
  const groups = new Map<string, CollectionInfo[]>()

  for (const c of collections) {
    const key = folderKey(c.name)
    if (!key) continue
    if (!groups.has(key)) {
      groups.set(key, [])
    }
    groups.get(key)!.push(c)
  }

  // Second pass: build a top-level sequence of either an ungrouped collection
  // or the folder at the first child's position. This keeps all folder
  // children contiguous under the folder while preserving relative order.
  const emittedGroups = new Set<string>()
  const rows: FolderRow[] = []

  for (const c of collections) {
    const key = folderKey(c.name)
    if (!key) {
      rows.push({ type: 'collection', collection: c })
      continue
    }
    if (emittedGroups.has(key)) continue
    emittedGroups.add(key)
    const children = groups.get(key)!
    const label =
      parseCollectionFolder(children[0].name).folder || key || '(folder)'
    rows.push({ type: 'folder', key, label, children })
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
