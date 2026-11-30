export interface FilterSpec {
  hideCompleted: boolean
  search: string
  // Lowercased tag values currently selected. Empty set means no tag filter.
  tags: Set<string>
}

export const DEFAULT_FILTER: FilterSpec = {
  hideCompleted: false,
  search: '',
  tags: new Set(),
}

export function isFilterActive(f: FilterSpec): boolean {
  return f.hideCompleted || f.search.trim() !== '' || f.tags.size > 0
}
