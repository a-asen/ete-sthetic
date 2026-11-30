import { useContactsPreferences } from '../../hooks/useContactsPreferences'
import {
  CONTACTS_ACTIVE_SYNC_OPTIONS,
  CONTACTS_BG_SYNC_OPTIONS,
  CONTACTS_SWITCH_FRESH_OPTIONS,
  type ContactSortAxis,
} from '../../services/contactsPreferences'
import { InactiveOpacitySettings } from '../InactiveOpacitySettings'
import { OpenInWindowRow } from '../OpenInWindowRow'
import { SettingsSection } from '../SettingsSection'
import {
  SettingsRow,
  SettingsSelect,
  SettingsToggle,
} from './SettingsControls'

const SORT_AXIS_OPTIONS: { value: ContactSortAxis; label: string }[] = [
  { value: 'fn', label: 'Display name' },
  { value: 'given', label: 'First name' },
  { value: 'family', label: 'Last name' },
  { value: 'modified', label: 'Recently modified' },
  { value: 'added', label: 'Recently added' },
]

function durLabel(min: number): string {
  if (min <= 0) return 'Off'
  if (min < 60) return `${min} min`
  return `${min / 60} h`
}

function freshLabel(min: number): string {
  if (min <= 0) return 'Always'
  return durLabel(min)
}

function ZoomRow({
  label,
  pct,
  onZoom,
}: {
  label: string
  pct: number
  onZoom: (delta: number | 'reset') => void
}) {
  return (
    <SettingsRow label={label}>
      <span className="flex items-center rounded-md border border-border text-text-muted">
        <button
          type="button"
          onClick={() => onZoom(-0.1)}
          disabled={pct <= 60}
          aria-label={`Smaller ${label}`}
          className="flex h-6 w-6 items-center justify-center rounded-l-md text-xs transition-colors hover:bg-surface-2 hover:text-text disabled:cursor-not-allowed disabled:opacity-40"
        >
          −
        </button>
        <button
          type="button"
          onClick={() => onZoom('reset')}
          aria-label={`Reset ${label}`}
          title="Reset"
          className="h-6 min-w-[2.75rem] border-x border-border px-1 text-[11px] tabular-nums transition-colors hover:bg-surface-2 hover:text-text"
        >
          {pct}%
        </button>
        <button
          type="button"
          onClick={() => onZoom(0.1)}
          disabled={pct >= 200}
          aria-label={`Larger ${label}`}
          className="flex h-6 w-6 items-center justify-center rounded-r-md text-sm transition-colors hover:bg-surface-2 hover:text-text disabled:cursor-not-allowed disabled:opacity-40"
        >
          +
        </button>
      </span>
    </SettingsRow>
  )
}

export function ContactsSettings() {
  const {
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
    showGroups,
    toggleShowGroups,
  } = useContactsPreferences()

  return (
    <>
      <SettingsSection id="contacts.zoom" label="Zoom" separated>
        <ZoomRow
          label="Address books"
          pct={Math.round(zoom.books * 100)}
          onZoom={(delta) => adjustZoom('books', delta)}
        />
        <ZoomRow
          label="Contact list"
          pct={Math.round(zoom.list * 100)}
          onZoom={(delta) => adjustZoom('list', delta)}
        />
        <ZoomRow
          label="Detail"
          pct={Math.round(zoom.detail * 100)}
          onZoom={(delta) => adjustZoom('detail', delta)}
        />
      </SettingsSection>

      <SettingsSection id="contacts.sync" label="Sync" separated>
        <SettingsRow label="Active book every">
          <SettingsSelect
            label="Active book every"
            value={String(activeSyncMin)}
            options={CONTACTS_ACTIVE_SYNC_OPTIONS.map((m) => ({
              value: String(m),
              label: durLabel(m),
            }))}
            onChange={(v) => setActiveSyncMin(Number(v))}
          />
        </SettingsRow>
        <SettingsRow label="Other books every">
          <SettingsSelect
            label="Other books every"
            value={String(bgSyncMin)}
            options={CONTACTS_BG_SYNC_OPTIONS.map((m) => ({
              value: String(m),
              label: durLabel(m),
            }))}
            onChange={(v) => setBgSyncMin(Number(v))}
          />
        </SettingsRow>
        <SettingsRow label="On open if older than">
          <SettingsSelect
            label="On open if older than"
            value={String(switchFreshMin)}
            options={CONTACTS_SWITCH_FRESH_OPTIONS.map((m) => ({
              value: String(m),
              label: freshLabel(m),
            }))}
            onChange={(v) => setSwitchFreshMin(Number(v))}
          />
        </SettingsRow>
      </SettingsSection>

      <SettingsSection id="contacts.sort" label="Sort" separated>
        <SettingsRow label="Books · reverse">
          <SettingsToggle
            checked={booksSortReverse}
            onChange={toggleBooksSortReverse}
            label="Reverse address-book order"
          />
        </SettingsRow>
        <SettingsRow label="Contacts · by">
          <SettingsSelect
            label="Sort contacts by"
            value={contactsSortAxis}
            options={SORT_AXIS_OPTIONS}
            onChange={(v) => setContactsSortAxis(v as ContactSortAxis)}
          />
        </SettingsRow>
        <SettingsRow label="Contacts · reverse">
          <SettingsToggle
            checked={contactsSortReverse}
            onChange={toggleContactsSortReverse}
            label="Reverse contact order"
          />
        </SettingsRow>
        <SettingsRow label="Show contact groups">
          <SettingsToggle
            checked={showGroups}
            onChange={toggleShowGroups}
            label="Show contact groups"
          />
        </SettingsRow>
      </SettingsSection>

      <InactiveOpacitySettings
        scope="contacts"
        sectionId="contacts.focus"
        separated
      />

      <SettingsSection id="contacts.popout" label="Window" separated>
        <OpenInWindowRow
          module="contacts"
          label="Open Contacts in new window"
        />
      </SettingsSection>
    </>
  )
}
