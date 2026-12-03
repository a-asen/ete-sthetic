import { useRef } from 'react'
import { useCollectionPreferences } from '../../hooks/useCollectionPreferences'
import { SettingsSection } from '../SettingsSection'
import { SettingsRow, SettingsToggle } from './SettingsControls'

export function CollectionsSettings() {
  const {
    delimiter,
    emptyLeafMode,
    setDelimiter,
    setEmptyLeafMode,
  } = useCollectionPreferences()

  const inputRef = useRef<HTMLInputElement>(null)

  const commitDelimiter = () => {
    const value = inputRef.current?.value ?? delimiter
    const next = setDelimiter(value)
    if (next === null && inputRef.current) {
      inputRef.current.value = delimiter
    }
  }

  const toggleMainMode = () => {
    setEmptyLeafMode(emptyLeafMode === 'main' ? 'legacy' : 'main')
  }

  return (
    <SettingsSection id="shared.collections" label="Collections" separated>
      <SettingsRow
        label={`'Work${delimiter}' is the Main collection`}
        description="In Main mode, an empty holder appears first inside its folder. In Legacy mode, it stays at the top level."
      >
        <SettingsToggle
          checked={emptyLeafMode === 'main'}
          onChange={toggleMainMode}
          label="Treat trailing delimiter as Main collection"
        />
      </SettingsRow>

      <SettingsRow
        label="Folder delimiter"
        description="Characters that split a collection name into folder and leaf."
      >
        <span className="flex items-center gap-1.5">
          <input
            key={delimiter}
            ref={inputRef}
            type="text"
            defaultValue={delimiter}
            spellCheck={false}
            onKeyDown={(e) => {
              if (e.key === 'Enter') {
                e.preventDefault()
                commitDelimiter()
              }
            }}
            onBlur={commitDelimiter}
            aria-label="Folder delimiter"
            className="w-24 rounded-md border border-border bg-surface-2 px-2 py-1 font-mono text-xs text-text outline-none focus:border-border-strong"
          />
          <button
            type="button"
            onClick={commitDelimiter}
            className="rounded-md bg-accent px-2 py-1 text-[11px] font-medium text-bg transition-opacity hover:opacity-90"
          >
            Apply
          </button>
        </span>
      </SettingsRow>

      <p className="px-3 pb-2 pt-0.5 text-[11px] leading-relaxed text-text-faint">
        With delimiter <code className="text-text-muted">{delimiter}</code>,{' '}
        <code className="text-text-muted">Work{delimiter}General</code> shows as{' '}
        <strong>General</strong> under the <strong>Work</strong> folder. In Main
        mode, <code className="text-text-muted">Work{delimiter}</code> appears
        first as <strong>Main</strong>. Names without the delimiter stay at the
        top level. This is visual only: every operation still uses the
        collection's real UID and raw full name.
      </p>
    </SettingsSection>
  )
}
