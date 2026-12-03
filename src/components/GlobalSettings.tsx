import { useEffect, useState } from 'react'
import {
  applyAccent,
  applyStoredTheme,
  applyTheme,
  CALIBRATION_STEP,
  DEFAULT_CALIBRATION,
  MAX_BRIGHTNESS,
  MAX_CONTRAST,
  MIN_BRIGHTNESS,
  MIN_CONTRAST,
  readStoredAccent,
  readStoredTheme,
  readStoredThemePref,
  readThemeCalibration,
  THEME_CALIBRATIONS_CHANGED_EVENT,
  THEME_CHANGED_EVENT,
  writeStoredAccent,
  writeStoredThemePref,
  writeThemeCalibration,
  type Theme,
  type ThemeCalibration,
  type ThemePref,
} from '../services/theme'
import {
  HINTS_CHANGED_EVENT,
  readHintsEnabled,
  setHintsEnabled,
} from '../services/hints'
import { getAccountInfo, logout, type AccountInfo } from '../services/etebase'
import {
  AUTO_SYNC_CHANGED_EVENT,
  AUTO_SYNC_OPTIONS,
  autoSyncLabel,
  readAutoSyncMin,
  writeAutoSyncMin,
} from '../services/autoSync'
import {
  DEFAULT_ICON_SCALE,
  ICON_SCALE_CHANGED_EVENT,
  readIconScale,
  writeIconScale,
} from '../services/iconScale'
import {
  DEFAULT_INTERFACE_SCALE,
  INTERFACE_SCALE_CHANGED_EVENT,
  readInterfaceScale,
  writeInterfaceScale,
} from '../services/interfaceScale'
import {
  MODULE_FLAGS_CHANGED_EVENT,
  readLaunchModule,
  readModuleEnabled,
  readModuleOrder,
  writeLaunchModule,
  type ModuleName,
} from '../services/moduleFlags'
import { SettingsWindow } from './SettingsWindow'
import { SettingsSection } from './SettingsSection'
import { ModuleToggles } from './ModuleToggles'
import { KeybindingsModal } from './KeybindingsModal'
import { CollectionsSettings } from './settings/CollectionsSettings'
import { TasksSettings } from './settings/TasksSettings'
import { CalendarSettings } from './settings/CalendarSettings'
import { ContactsSettings } from './settings/ContactsSettings'

// Curated accent presets (default mint first) — mirrors the tasks popover.
const ACCENT_PRESETS = [
  '#2f8a6c',
  '#3b82f6',
  '#8b5cf6',
  '#e0699f',
  '#e07a3f',
  '#d9b23a',
  '#10b981',
  '#ef4444',
]

const SECTIONS = [
  { id: 'shared.appearance', label: 'Appearance' },
  { id: 'shared.sync', label: 'Sync' },
  { id: 'shared.modules', label: 'Modules' },
  { id: 'shared.launch', label: 'Launch' },
  { id: 'shared.collections', label: 'Collections' },
  { id: 'tasks.display', label: 'Display' },
  { id: 'tasks.lists', label: 'Lists' },
  { id: 'tasks.navigation', label: 'Navigation' },
  { id: 'tasks.zoom', label: 'Zoom' },
  { id: 'tasks.sync', label: 'Sync' },
  { id: 'tasks.row', label: 'Task row' },
  { id: 'tasks.focus', label: 'Focus' },
  { id: 'tasks.keybindings', label: 'Keyboard shortcuts' },
  { id: 'tasks.window', label: 'Window' },
  { id: 'tasks.blueprints', label: 'Task Blueprints' },
  { id: 'calendar.display', label: 'Display' },
  { id: 'calendar.bdayCategories', label: 'Birthday categories' },
  { id: 'calendar.timezone', label: 'Timezone' },
  { id: 'calendar.weather', label: 'Weather' },
  { id: 'calendar.zoom', label: 'Zoom' },
  { id: 'calendar.sort', label: 'Sort calendars' },
  { id: 'calendar.window', label: 'Visible hours' },
  { id: 'calendar.popout', label: 'Pop out' },
  { id: 'contacts.zoom', label: 'Zoom' },
  { id: 'contacts.sync', label: 'Sync' },
  { id: 'contacts.sort', label: 'Sort' },
  { id: 'contacts.focus', label: 'Focus' },
  { id: 'contacts.popout', label: 'Window' },
  { id: 'shared.account', label: 'Account' },
] as const

// App-wide ("general") settings — appearance, sync, modules, launch, account,
// plus every module's view preferences — surfaced from the top-bar gear next
// to the sync pill rather than buried in per-module popovers. Reuses the same
// SettingsWindow + SettingsSection shell the per-module popovers use.
export function GlobalSettings({
  onClose,
  onLoggedOut,
}: {
  onClose: () => void
  onLoggedOut: () => void
}) {
  const [themePref, setThemePrefState] = useState<ThemePref>(
    readStoredThemePref,
  )
  const [activeTheme, setActiveTheme] = useState<Theme>(() =>
    readStoredTheme(),
  )
  const setTheme = (p: ThemePref) => {
    writeStoredThemePref(p)
    applyStoredTheme()
    setThemePrefState(p)
  }

  const [accent, setAccentState] = useState<string | null>(readStoredAccent)
  const setAccent = (hex: string | null) => {
    writeStoredAccent(hex)
    applyAccent(hex)
    setAccentState(hex)
  }
  const [hex, setHex] = useState(accent ?? '#2f8a6c')
  const hexValid = /^#[0-9a-fA-F]{6}$/.test(hex)

  const [lightCalib, setLightCalib] = useState<ThemeCalibration>(() =>
    readThemeCalibration('light'),
  )
  const [darkCalib, setDarkCalib] = useState<ThemeCalibration>(() =>
    readThemeCalibration('dark'),
  )

  // Keep calibration sliders in sync with edits from other windows and
  // with system theme changes.
  useEffect(() => {
    const refresh = () => {
      setLightCalib(readThemeCalibration('light'))
      setDarkCalib(readThemeCalibration('dark'))
    }
    window.addEventListener(THEME_CALIBRATIONS_CHANGED_EVENT, refresh)
    return () =>
      window.removeEventListener(THEME_CALIBRATIONS_CHANGED_EVENT, refresh)
  }, [])

  // Global icon scale. Initialises from the service and stays in sync with
  // changes from other settings windows via the custom event.
  const [iconScale, setIconScale] = useState<number>(readIconScale)
  useEffect(() => {
    const refresh = () => setIconScale(readIconScale())
    window.addEventListener(ICON_SCALE_CHANGED_EVENT, refresh)
    return () => window.removeEventListener(ICON_SCALE_CHANGED_EVENT, refresh)
  }, [])

  // Global interface scale. Drives the top-left nav group and the tasks
  // sidebar together; icon scale is an additional relative adjustment.
  const [interfaceScale, setInterfaceScale] = useState<number>(readInterfaceScale)
  useEffect(() => {
    const refresh = () => setInterfaceScale(readInterfaceScale())
    window.addEventListener(INTERFACE_SCALE_CHANGED_EVENT, refresh)
    return () =>
      window.removeEventListener(INTERFACE_SCALE_CHANGED_EVENT, refresh)
  }, [])

  useEffect(() => {
    const refresh = (e: Event) => {
      const detail = (e as CustomEvent<{ theme: Theme }>).detail
      if (detail?.theme) setActiveTheme(detail.theme)
    }
    window.addEventListener(THEME_CHANGED_EVENT, refresh)
    return () => window.removeEventListener(THEME_CHANGED_EVENT, refresh)
  }, [])

  const updateCalibration = (theme: Theme, patch: Partial<ThemeCalibration>) => {
    const next = {
      ...(theme === 'light' ? lightCalib : darkCalib),
      ...patch,
    }
    writeThemeCalibration(theme, next)
    if (activeTheme === theme) {
      applyTheme(theme)
    }
  }

  const [hintsOn, setHintsOn] = useState(readHintsEnabled)
  useEffect(() => {
    const refresh = () => setHintsOn(readHintsEnabled())
    window.addEventListener(HINTS_CHANGED_EVENT, refresh)
    return () => window.removeEventListener(HINTS_CHANGED_EVENT, refresh)
  }, [])

  // Preferred launch module. 'home' = "no preference" (the default of
  // tasks-when-enabled-else-first-enabled). Re-reads on module-flag flips
  // so disabling the chosen module updates the dropdown, and the list of
  // selectable modules tracks the enabled set.
  const [launchModule, setLaunchModuleState] = useState<ModuleName | 'home'>(
    () => readLaunchModule() ?? 'home',
  )
  useEffect(() => {
    const refresh = () =>
      setLaunchModuleState(readLaunchModule() ?? 'home')
    window.addEventListener(MODULE_FLAGS_CHANGED_EVENT, refresh)
    return () =>
      window.removeEventListener(MODULE_FLAGS_CHANGED_EVENT, refresh)
  }, [])
  const setLaunch = (m: ModuleName | 'home') => {
    writeLaunchModule(m === 'home' ? null : m)
    setLaunchModuleState(m)
  }
  // Only enabled modules are pickable as a launch target; a module the
  // user has disabled shouldn't be offered as a landing page.
  const launchOptions = readModuleOrder().filter(readModuleEnabled)

  const [account, setAccount] = useState<AccountInfo | null>(null)
  const [signingOut, setSigningOut] = useState(false)
  const [showKeybindings, setShowKeybindings] = useState(false)
  useEffect(() => {
    let alive = true
    getAccountInfo().then((a) => {
      if (alive) setAccount(a)
    })
    return () => {
      alive = false
    }
  }, [])

  // Global auto-sync cadence (minutes; 0 = off). Kept in state so the
  // select reflects the pref instantly; the service broadcasts changes
  // so App's interval + any other open settings windows reschedule.
  const [autoSyncMin, setAutoSyncMinState] = useState<number>(
    readAutoSyncMin,
  )
  useEffect(() => {
    const refresh = () => setAutoSyncMinState(readAutoSyncMin())
    window.addEventListener(AUTO_SYNC_CHANGED_EVENT, refresh)
    return () =>
      window.removeEventListener(AUTO_SYNC_CHANGED_EVENT, refresh)
  }, [])
  const setAutoSync = (n: number) => {
    writeAutoSyncMin(n)
    setAutoSyncMinState(n)
  }

  async function handleSignOut() {
    if (signingOut) return
    setSigningOut(true)
    await logout()
    onClose()
    onLoggedOut()
  }

  return (
    <>
      <SettingsWindow title="Settings" sections={SECTIONS} onClose={onClose}>
      <SettingsSection id="shared.appearance" label="Appearance" separated>
        <Row label="Theme">
          <span className="flex items-center rounded-md border border-border text-[11px] text-text-muted">
            {(['system', 'light', 'dark'] as const).map((p, i) => (
              <button
                key={p}
                type="button"
                onClick={() => setTheme(p)}
                aria-pressed={themePref === p}
                className={`h-6 px-2 capitalize transition-colors ${
                  i === 0 ? 'rounded-l-md' : ''
                } ${i === 2 ? 'rounded-r-md' : 'border-r border-border'} ${
                  themePref === p
                    ? 'bg-accent-soft text-accent'
                    : 'hover:bg-surface-2 hover:text-text'
                }`}
              >
                {p}
              </button>
            ))}
          </span>
        </Row>

        <div className="px-3 py-2">
          <p className="mb-1.5 text-[11px] text-text-faint">Accent</p>
          <div className="flex flex-wrap gap-1.5">
            {ACCENT_PRESETS.map((c) => (
              <button
                key={c}
                type="button"
                onClick={() => setAccent(c)}
                title={c}
                aria-label={`Accent ${c}`}
                className={`h-5 w-5 rounded-full border transition-transform hover:scale-110 ${
                  accent === c ? 'border-text' : 'border-border'
                }`}
                style={{ background: c }}
              />
            ))}
            <button
              type="button"
              onClick={() => setAccent(null)}
              title="Theme default"
              aria-label="Default accent"
              className={`flex h-5 w-5 items-center justify-center rounded-full border text-[10px] transition-colors ${
                accent === null
                  ? 'border-text text-text'
                  : 'border-border text-text-faint hover:border-border-strong hover:text-text-muted'
              }`}
            >
              ✕
            </button>
          </div>
          <div className="mt-2 flex items-center gap-1.5">
            <input
              type="color"
              value={hexValid ? hex : '#2f8a6c'}
              onChange={(e) => setHex(e.target.value)}
              aria-label="Custom accent picker"
              className="h-6 w-7 shrink-0 cursor-pointer rounded border border-border bg-transparent p-0"
            />
            <input
              type="text"
              value={hex}
              spellCheck={false}
              onChange={(e) => setHex(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter' && hexValid) {
                  e.preventDefault()
                  setAccent(hex.toLowerCase())
                }
              }}
              aria-label="Custom accent hex"
              className="min-w-0 flex-1 rounded-md border border-border bg-surface-2 px-1.5 py-1 font-mono text-xs text-text outline-none focus:border-border-strong"
            />
            <button
              type="button"
              disabled={!hexValid}
              onClick={() => setAccent(hex.toLowerCase())}
              className="shrink-0 rounded-md bg-accent px-2 py-1 text-[11px] font-medium text-bg transition-opacity hover:opacity-90 disabled:cursor-not-allowed disabled:opacity-40"
            >
              Set
            </button>
          </div>
        </div>

        <div className="px-3 py-2">
          <p className="mb-1 text-[11px] font-medium text-text-muted">
            Light & dark tuning
          </p>
          <p className="mb-2 text-[10px] leading-relaxed text-text-faint">
            Brightness and contrast are saved separately for each theme and
            preview immediately on the active theme. Text contrast is
            preserved so legibility never depends on a whole-page filter.
          </p>
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <CalibrationCard
              title="Light theme"
              calibration={lightCalib}
              onChange={(patch) => updateCalibration('light', patch)}
            />
            <CalibrationCard
              title="Dark theme"
              calibration={darkCalib}
              onChange={(patch) => updateCalibration('dark', patch)}
            />
          </div>
        </div>

        <div className="px-3 py-2">
          <p className="mb-1 text-[11px] font-medium text-text-muted">
            Display scale
          </p>
          <p className="mb-2 text-[10px] leading-relaxed text-text-faint">
            Interface scale drives the top-left navigation and the tasks
            sidebar together. Icon scale adjusts icons relative to that
            baseline, so buttons stay proportional at every size.
          </p>
          <div className="mb-2">
            <Slider
              label="Interface scale"
              value={Math.round(interfaceScale * 100)}
              min={75}
              max={150}
              step={5}
              onChange={(v) => {
                const next = v / 100
                writeInterfaceScale(next)
                setInterfaceScale(next)
              }}
            />
          </div>
          <div className="flex items-center gap-3">
            <div className="flex-1">
              <Slider
                label="Icon scale"
                value={Math.round(iconScale * 100)}
                min={75}
                max={150}
                step={5}
                onChange={(v) => {
                  const next = v / 100
                  writeIconScale(next)
                  setIconScale(next)
                }}
              />
            </div>
            <button
              type="button"
              onClick={() => {
                writeInterfaceScale(DEFAULT_INTERFACE_SCALE)
                setInterfaceScale(DEFAULT_INTERFACE_SCALE)
                writeIconScale(DEFAULT_ICON_SCALE)
                setIconScale(DEFAULT_ICON_SCALE)
              }}
              className="text-[10px] text-text-faint transition-colors hover:text-text-muted"
            >
              Reset scales
            </button>
          </div>
        </div>

        <Row label="Show usage hints">
          <Toggle
            on={hintsOn}
            onClick={() => setHintsEnabled(!hintsOn)}
            label="Show usage hints"
          />
        </Row>
      </SettingsSection>

      <SettingsSection id="shared.sync" label="Sync" separated>
        <Row label="Auto-sync every">
          <select
            value={autoSyncMin}
            onChange={(e) => setAutoSync(Number(e.target.value))}
            aria-label="Auto-sync interval"
            className="h-6 rounded-md border border-border bg-surface-2 px-1.5 text-[11px] text-text outline-none focus:border-border-strong"
          >
            {AUTO_SYNC_OPTIONS.map((o) => (
              <option key={o} value={o}>
                {autoSyncLabel(o)}
              </option>
            ))}
          </select>
        </Row>
        <p className="px-3 pb-2 text-[10px] leading-relaxed text-text-faint">
          Syncs every enabled module (tasks, calendar, contacts) on this
          cadence, and refreshes any module showing data older than the
          window when you switch to it or refocus the app. Per-module
          intervals in each view's own settings still apply on top.
        </p>
      </SettingsSection>

      <ModuleToggles separated />

      <SettingsSection id="shared.launch" label="Launch" separated>
        <Row label="Open on launch">
          <select
            value={launchModule}
            onChange={(e) =>
              setLaunch(e.target.value as ModuleName | 'home')
            }
            className="h-6 rounded-md border border-border bg-surface-2 px-1.5 text-[11px] text-text outline-none focus:border-border-strong"
          >
            <option value="home">Default (Tasks)</option>
            {launchOptions.map((m) => (
              <option key={m} value={m}>
                {m === 'home'
                  ? 'Home'
                  : m.charAt(0).toUpperCase() + m.slice(1)}
              </option>
            ))}
          </select>
        </Row>
      </SettingsSection>

      <CollectionsSettings />

      <TasksSettings onShowKeybindings={() => setShowKeybindings(true)} />

      <CalendarSettings />

      <ContactsSettings />

      <SettingsSection id="shared.account" label="Account" separated>
        <div className="space-y-2 px-3 py-2 text-xs">
          {account ? (
            <>
              <Field label="Account" value={account.username} />
              {account.email && <Field label="Email" value={account.email} />}
              <Field label="Server" value={account.serverUrl} />
            </>
          ) : (
            <p className="text-text-faint">Not signed in.</p>
          )}
          <button
            type="button"
            onClick={handleSignOut}
            disabled={signingOut}
            className="mt-1 w-full rounded-md border border-border px-3 py-1.5 text-text-muted transition-colors hover:bg-surface-2 hover:text-text disabled:cursor-not-allowed disabled:opacity-50"
          >
            {signingOut ? 'Signing out…' : 'Sign out'}
          </button>
        </div>
      </SettingsSection>
    </SettingsWindow>

    {showKeybindings && (
      <KeybindingsModal onClose={() => setShowKeybindings(false)} />
    )}
  </>
  )
}

function CalibrationCard({
  title,
  calibration,
  onChange,
}: {
  title: string
  calibration: ThemeCalibration
  onChange: (patch: Partial<ThemeCalibration>) => void
}) {
  return (
    <div className="rounded-xl border border-border bg-surface-2 p-3">
      <div className="mb-2.5 flex items-center justify-between">
        <span className="text-xs font-medium text-text">{title}</span>
        <button
          type="button"
          onClick={() => onChange({ ...DEFAULT_CALIBRATION })}
          className="text-[10px] text-text-faint transition-colors hover:text-text-muted"
        >
          Reset
        </button>
      </div>
      <Slider
        label={`${title} brightness`}
        value={calibration.brightness}
        min={MIN_BRIGHTNESS}
        max={MAX_BRIGHTNESS}
        step={CALIBRATION_STEP}
        onChange={(v) => onChange({ brightness: v })}
      />
      <Slider
        label={`${title} contrast`}
        value={calibration.contrast}
        min={MIN_CONTRAST}
        max={MAX_CONTRAST}
        step={CALIBRATION_STEP}
        onChange={(v) => onChange({ contrast: v })}
      />
    </div>
  )
}

function Slider({
  label,
  value,
  min,
  max,
  step,
  onChange,
}: {
  label: string
  value: number
  min: number
  max: number
  step: number
  onChange: (value: number) => void
}) {
  const id = label.toLowerCase().replace(/[^a-z0-9]+/g, '-')
  return (
    <div className="mb-2 last:mb-0">
      <div className="mb-1 flex items-center justify-between">
        <label className="text-[10px] text-text-muted" htmlFor={id}>
          {label}
        </label>
        <output
          htmlFor={id}
          className="text-[10px] tabular-nums text-text-faint"
        >
          {value}%
        </output>
      </div>
      <input
        id={id}
        type="range"
        min={min}
        max={max}
        step={step}
        value={value}
        onChange={(e) => onChange(Number(e.target.value))}
        aria-label={label}
        className="w-full accent-accent"
      />
    </div>
  )
}

function Row({
  label,
  children,
}: {
  label: string
  children: React.ReactNode
}) {
  return (
    <div className="flex items-center justify-between gap-3 px-3 py-2">
      <span className="text-xs text-text-muted">{label}</span>
      {children}
    </div>
  )
}

function Field({ label, value }: { label: string; value: string }) {
  return (
    <div className="space-y-0.5">
      <span className="block text-[10px] font-medium uppercase tracking-wide text-text-faint">
        {label}
      </span>
      <span className="block break-all text-text">{value}</span>
    </div>
  )
}

function Toggle({
  on,
  onClick,
  label,
}: {
  on: boolean
  onClick: () => void
  label: string
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      role="switch"
      aria-checked={on}
      aria-label={label}
      className={`relative h-5 w-9 shrink-0 rounded-full border transition-colors ${
        on ? 'border-accent/50 bg-accent-soft' : 'border-border bg-surface-2'
      }`}
    >
      <span
        className={`absolute top-0.5 h-3.5 w-3.5 rounded-full transition-all ${
          on ? 'left-4 bg-accent' : 'left-0.5 bg-text-faint'
        }`}
      />
    </button>
  )
}
