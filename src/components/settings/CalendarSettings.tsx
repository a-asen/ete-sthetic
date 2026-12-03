import { useCallback, useEffect, useState } from 'react'
import { useCalendarPreferences } from '../../hooks/useCalendarPreferences'
import { SettingsSection } from '../SettingsSection'
import { OpenInWindowRow } from '../OpenInWindowRow'
import {
  SettingsRow,
  SettingsSelect,
  SettingsToggle,
} from './SettingsControls'
import {
  TimezoneSection,
  WeatherSection,
  WindowRow,
} from '../calendar/CalendarSettingsPopover'
import {
  BDAY_UNCATEGORISED,
  bdayCategoriesIndex,
  loadCalBirthdays,
  type CalBirthday,
} from '../../services/birthdays'

// Reusable collapsible calendar settings content for the consolidated
// GlobalSettings panel. Lives in `src/components/settings/` alongside
// SettingsControls and is consumed by GlobalSettings without touching
// per-module views. All preferences flow through `useCalendarPreferences`,
// so edits persist, broadcast, and stay in sync with open module popovers.
export function CalendarSettings() {
  const {
    showWeekNum,
    toggleShowWeekNum,
    showTasks,
    toggleShowTasks,
    showBirthdays,
    toggleShowBirthdays,
    hiddenBdayCategories,
    toggleBdayCategory,
    weatherLocation,
    setWeatherLocation,
    weatherUnits,
    setWeatherUnits,
    weatherRefreshMin,
    setWeatherRefreshMin,
    weatherPastDays,
    setWeatherPastDays,
    weatherProvider,
    setWeatherProvider,
    weatherCustomUrl,
    setWeatherCustomUrl,
    weatherExternalPanel,
    setWeatherExternalPanel,
    weatherYrPlace,
    setWeatherYrPlace,
    weatherCustomEmbedUrl,
    setWeatherCustomEmbedUrl,
    weatherBackground,
    setWeatherBackground,
    weatherToolbarIcon,
    setWeatherToolbarIcon,
    weatherArchive,
    setWeatherArchive,
    calMainZoom,
    adjustCalMainZoom,
    calSidebarZoom,
    adjustCalSidebarZoom,
    calHourPx,
    adjustCalHourPx,
    calSort,
    setCalSort,
    calSortReverse,
    toggleCalSortReverse,
    dayWindowOn,
    toggleDayWindow,
    dayWindow,
    setDayWindow,
    weekendWindowOn,
    toggleWeekendWindow,
    weekendWindow,
    setWeekendWindow,
  } = useCalendarPreferences()

  // Birthday categories are loaded on demand when the overlay is
  // enabled. `null` means "loading / not loaded yet". Empty array means
  // the load finished with no categories. We reset to `null` when the
  // user toggles birthdays on so the UI shows a loading state; the
  // actual load runs in an effect and only calls setState inside async
  // callbacks to avoid the set-state-in-effect lint rule.
  const [bdayCategories, setBdayCategories] = useState<string[] | null>(null)

  useEffect(() => {
    if (!showBirthdays) return
    const ac = new AbortController()
    loadCalBirthdays(ac.signal)
      .then((birthdays: CalBirthday[]) => {
        if (ac.signal.aborted) return
        setBdayCategories(bdayCategoriesIndex(birthdays))
      })
      .catch(() => {
        if (!ac.signal.aborted) setBdayCategories([])
      })
    return () => ac.abort()
  }, [showBirthdays])

  const handleToggleBirthdays = useCallback(() => {
    toggleShowBirthdays()
    if (!showBirthdays) {
      setBdayCategories(null)
    }
  }, [toggleShowBirthdays, showBirthdays])

  return (
    <>
      <SettingsSection id="calendar.display" label="Display" separated>
        <SettingsRow label="Week numbers">
          <SettingsToggle
            checked={showWeekNum}
            onChange={toggleShowWeekNum}
            label="Week numbers"
          />
        </SettingsRow>
        <SettingsRow label="Tasks with due dates">
          <SettingsToggle
            checked={showTasks}
            onChange={toggleShowTasks}
            label="Tasks with due dates"
          />
        </SettingsRow>
        <SettingsRow label="Contact birthdays">
          <SettingsToggle
            checked={showBirthdays}
            onChange={handleToggleBirthdays}
            label="Contact birthdays"
          />
        </SettingsRow>
      </SettingsSection>

      <SettingsSection
        id="calendar.bdayCategories"
        label="Birthday categories"
        separated
      >
        {!showBirthdays ? (
          <p className="px-3 py-2 text-[11px] text-text-faint">
            Enable contact birthdays above to configure categories.
          </p>
        ) : bdayCategories === null ? (
          <p className="px-3 py-2 text-[11px] text-text-faint">
            Loading birthday categories…
          </p>
        ) : bdayCategories.length === 0 ? (
          <p className="px-3 py-2 text-[11px] text-text-faint">
            No birthday categories found.
          </p>
        ) : (
          <>
            <p className="px-3 pb-1 pt-0.5 text-[11px] text-text-faint">
              Uncheck a category to hide those birthdays. Multi-tag contacts
              show as long as at least one tag is on.
            </p>
            {bdayCategories.map((cat) => {
              const isSentinel = cat === BDAY_UNCATEGORISED
              const label = isSentinel ? '(no category)' : cat
              const checked = !hiddenBdayCategories.has(cat)
              return (
                <label
                  key={cat}
                  className="flex items-center gap-2 px-3 py-1.5 text-xs text-text-muted hover:bg-surface-2"
                >
                  <input
                    type="checkbox"
                    checked={checked}
                    onChange={() => toggleBdayCategory(cat)}
                    className="h-3.5 w-3.5 cursor-pointer accent-current"
                  />
                  <span
                    className={`min-w-0 flex-1 truncate ${
                      isSentinel ? 'italic text-text-faint' : ''
                    }`}
                  >
                    {label}
                  </span>
                </label>
              )
            })}
          </>
        )}
      </SettingsSection>

      <SettingsSection id="calendar.timezone" label="Timezone" separated>
        <TimezoneSection />
      </SettingsSection>

      <SettingsSection id="calendar.weather" label="Weather" separated>
        <WeatherSection
          location={weatherLocation}
          onSetLocation={setWeatherLocation}
          units={weatherUnits}
          onSetUnits={setWeatherUnits}
          refreshMin={weatherRefreshMin}
          onSetRefreshMin={setWeatherRefreshMin}
          pastDays={weatherPastDays}
          onSetPastDays={setWeatherPastDays}
          provider={weatherProvider}
          onSetProvider={setWeatherProvider}
          customUrl={weatherCustomUrl}
          onSetCustomUrl={setWeatherCustomUrl}
          externalPanel={weatherExternalPanel}
          onSetExternalPanel={setWeatherExternalPanel}
          yrPlace={weatherYrPlace}
          onSetYrPlace={setWeatherYrPlace}
          customEmbedUrl={weatherCustomEmbedUrl}
          onSetCustomEmbedUrl={setWeatherCustomEmbedUrl}
          background={weatherBackground}
          onSetBackground={setWeatherBackground}
          toolbarIcon={weatherToolbarIcon}
          onSetToolbarIcon={setWeatherToolbarIcon}
          archive={weatherArchive}
          onSetArchive={setWeatherArchive}
        />
      </SettingsSection>

      <SettingsSection id="calendar.zoom" label="Zoom" separated>
        <SettingsRow label="Sidebar zoom">
          <Stepper
            label="Sidebar zoom"
            value={`${Math.round(calSidebarZoom * 100)}%`}
            onDec={() => adjustCalSidebarZoom(-0.1)}
            onInc={() => adjustCalSidebarZoom(0.1)}
            onReset={() => adjustCalSidebarZoom('reset')}
          />
        </SettingsRow>
        <SettingsRow label="Calendar zoom">
          <Stepper
            label="Calendar zoom"
            value={`${Math.round(calMainZoom * 100)}%`}
            onDec={() => adjustCalMainZoom(-0.1)}
            onInc={() => adjustCalMainZoom(0.1)}
            onReset={() => adjustCalMainZoom('reset')}
          />
        </SettingsRow>
        <SettingsRow label="Day / week height">
          <Stepper
            label="Day / week height"
            value={`${calHourPx}px`}
            onDec={() => adjustCalHourPx(-6)}
            onInc={() => adjustCalHourPx(6)}
            onReset={() => adjustCalHourPx('reset')}
          />
        </SettingsRow>
        <p className="px-3 pb-2 pt-0.5 text-[11px] text-text-faint">
          Day/week height elongates the time grid only. Sidebar and calendar
          zooms scale the rest independently.
        </p>
      </SettingsSection>

      <SettingsSection id="calendar.sort" label="Sort calendars" separated>
        <SettingsRow label="Order">
          <SettingsSelect
            label="Sort calendars"
            value={calSort}
            options={[
              { value: 'original', label: 'As listed' },
              { value: 'name', label: 'Name (A–Z)' },
            ]}
            onChange={(v) => setCalSort(v as 'original' | 'name')}
          />
        </SettingsRow>
        <SettingsRow label="Reverse">
          <SettingsToggle
            checked={calSortReverse}
            onChange={toggleCalSortReverse}
            label="Reverse calendar sort"
          />
        </SettingsRow>
      </SettingsSection>

      <SettingsSection id="calendar.window" label="Visible hours" separated>
        <SettingsRow label="Limit visible hours">
          <SettingsToggle
            checked={dayWindowOn}
            onChange={toggleDayWindow}
            label="Limit visible hours"
          />
        </SettingsRow>
        {dayWindowOn && (
          <WindowRow
            label="Day window"
            value={dayWindow}
            onChange={setDayWindow}
          />
        )}
        <SettingsRow label="Different window on weekends">
          <SettingsToggle
            checked={weekendWindowOn}
            onChange={toggleWeekendWindow}
            label="Different window on weekends"
          />
        </SettingsRow>
        {weekendWindowOn && (
          <WindowRow
            label="Weekend (Sat–Sun)"
            value={weekendWindow}
            onChange={setWeekendWindow}
          />
        )}
        <p className="px-3 pb-2 pt-0.5 text-[11px] text-text-faint">
          Set an end past 24:00 (shown “+1d”) to extend the grid into the next
          day. The morning before the start hour is hidden.
        </p>
      </SettingsSection>

      <SettingsSection id="calendar.popout" label="Pop out" separated>
        <OpenInWindowRow
          module="calendar"
          label="Open Calendar in new window"
        />
      </SettingsSection>
    </>
  )
}

// Compact stepper with explicit reset, matching the calendar popover's
// zoom controls. Used here because the shared SettingsStepper does not
// expose a reset action and the hook adjusters expect deltas.
function Stepper({
  label,
  value,
  onDec,
  onInc,
  onReset,
}: {
  label: string
  value: string
  onDec: () => void
  onInc: () => void
  onReset: () => void
}) {
  return (
    <span className="flex items-center rounded-md border border-border text-text-muted">
      <button
        type="button"
        onClick={onDec}
        aria-label={`Decrease ${label}`}
        className="flex h-6 w-6 items-center justify-center rounded-l-md text-xs transition-colors hover:bg-surface-2 hover:text-text"
      >
        −
      </button>
      <button
        type="button"
        onClick={onReset}
        aria-label={`Reset ${label}`}
        title="Reset"
        className="h-6 min-w-[3rem] border-x border-border px-1 text-[11px] tabular-nums transition-colors hover:bg-surface-2 hover:text-text"
      >
        {value}
      </button>
      <button
        type="button"
        onClick={onInc}
        aria-label={`Increase ${label}`}
        className="flex h-6 w-6 items-center justify-center rounded-r-md text-sm transition-colors hover:bg-surface-2 hover:text-text"
      >
        +
      </button>
    </span>
  )
}
