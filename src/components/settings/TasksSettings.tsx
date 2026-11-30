import { useEffect, useState } from 'react'
import {
  REORDER_STEP_MAX,
  REORDER_STEP_MIN,
  SCROLL_HEADROOM_MAX,
  SCROLL_HEADROOM_MIN,
  TASK_ROW_SETTINGS_CHANGED_EVENT,
  readAutoFocusQuickAdd,
  readFollowNewTaskOnShiftEnter,
  readNewTaskFocus,
  readNewTaskHighlight,
  readReorderStep,
  readScrollHeadroom,
  readShowCompletedSubtaskCount,
  readShowSidebarSyncAge,
  readShowTaskDetails,
  readShowTotalSubtaskCount,
  setAutoFocusQuickAdd,
  setFollowNewTaskOnShiftEnter,
  setNewTaskFocus,
  setNewTaskHighlight,
  setReorderStep,
  setScrollHeadroom,
  setShowCompletedSubtaskCount,
  setShowSidebarSyncAge,
  setShowTaskDetails,
  setShowTotalSubtaskCount,
  type NewTaskFocus,
  type NewTaskHighlight,
} from '../../services/taskRowSettings'
import { useTaskPreferences } from '../../hooks/useTaskPreferences'
import { BlueprintsSettings } from '../BlueprintsSettings'
import { InactiveOpacitySettings } from '../InactiveOpacitySettings'
import { KeybindingEditor } from '../KeybindingEditor'
import { OpenInWindowRow } from '../OpenInWindowRow'
import { SettingsSection } from '../SettingsSection'
import {
  SettingsRow,
  SettingsSelect,
  SettingsStepper,
  SettingsToggle,
} from './SettingsControls'

interface Props {
  onShowKeybindings?: () => void
}

const SIDEBAR_SORT_OPTIONS = [
  { value: 'name', label: 'Name' },
  { value: 'open', label: 'Open count' },
  { value: 'total', label: 'Total count' },
] as const

function durLabel(min: number): string {
  if (min <= 0) return 'Off'
  if (min < 60) return `${min} min`
  const h = min / 60
  return `${h} h`
}

function freshLabel(min: number): string {
  if (min <= 0) return 'Always'
  return durLabel(min)
}

function pct(value: number): string {
  return `${Math.round(value * 100)}%`
}

export function TasksSettings({ onShowKeybindings }: Props) {
  const {
    filter,
    toggleHideCompleted,
    phonePriority,
    togglePhonePriority,
    sidebarSort,
    setSidebarSort,
    showDeletedLists,
    toggleShowDeletedLists,
    zoom,
    adjustZoom,
    activeSyncMin,
    setActiveSyncMin,
    activeSyncOptions,
    bgSyncMin,
    setBgSyncMin,
    bgSyncOptions,
    switchFreshMin,
    setSwitchFreshMin,
    switchFreshOptions,
  } = useTaskPreferences()

  // Task-row-owned preferences live outside the hook so they can be reused
  // without coupling the hook to every row-level toggle.
  const [showDetails, setShowDetailsState] = useState(readShowTaskDetails)
  const [showCompletedCount, setShowCompletedCountState] = useState(
    readShowCompletedSubtaskCount,
  )
  const [showTotalCount, setShowTotalCountState] = useState(
    readShowTotalSubtaskCount,
  )
  const [scrollHeadroom, setScrollHeadroomState] = useState(readScrollHeadroom)
  const [reorderStep, setReorderStepState] = useState(readReorderStep)
  const [showSidebarSyncAge, setShowSidebarSyncAgeState] = useState(
    readShowSidebarSyncAge,
  )
  const [newTaskHighlight, setNewTaskHighlightState] = useState(
    readNewTaskHighlight,
  )
  const [newTaskFocus, setNewTaskFocusState] = useState(readNewTaskFocus)
  const [followOnShift, setFollowOnShiftState] = useState(
    readFollowNewTaskOnShiftEnter,
  )
  const [autoFocusQuickAdd, setAutoFocusQuickAddState] = useState(
    readAutoFocusQuickAdd,
  )

  useEffect(() => {
    const refresh = () => {
      setShowDetailsState(readShowTaskDetails())
      setShowCompletedCountState(readShowCompletedSubtaskCount())
      setShowTotalCountState(readShowTotalSubtaskCount())
      setScrollHeadroomState(readScrollHeadroom())
      setReorderStepState(readReorderStep())
      setShowSidebarSyncAgeState(readShowSidebarSyncAge())
      setNewTaskHighlightState(readNewTaskHighlight())
      setNewTaskFocusState(readNewTaskFocus())
      setFollowOnShiftState(readFollowNewTaskOnShiftEnter())
      setAutoFocusQuickAddState(readAutoFocusQuickAdd())
    }
    window.addEventListener(TASK_ROW_SETTINGS_CHANGED_EVENT, refresh)
    return () =>
      window.removeEventListener(TASK_ROW_SETTINGS_CHANGED_EVENT, refresh)
  }, [])

  const handleZoom = (zone: 'sidebar' | 'tasks' | 'details', nextPct: number) => {
    const currentPct = Math.round(zoom[zone] * 100)
    const delta = (nextPct - currentPct) / 100
    if (delta !== 0) adjustZoom(zone, delta)
  }

  return (
    <>
      <SettingsSection id="tasks.display" label="Display" separated>
        <SettingsRow label="Hide completed">
          <SettingsToggle
            checked={filter.hideCompleted}
            onChange={toggleHideCompleted}
            label="Hide completed tasks"
          />
        </SettingsRow>
        <SettingsRow label="Phone-friendly priority">
          <SettingsToggle
            checked={phonePriority}
            onChange={togglePhonePriority}
            label="Phone-friendly priority"
          />
        </SettingsRow>
        <SettingsRow
          label="Sidebar: show last-sync age"
          description="Per-list sync time badges on sidebar rows"
        >
          <SettingsToggle
            checked={showSidebarSyncAge}
            onChange={() => setShowSidebarSyncAge(!showSidebarSyncAge)}
            label="Show last-sync age on sidebar list rows"
          />
        </SettingsRow>
      </SettingsSection>

      <SettingsSection id="tasks.lists" label="Lists" separated>
        <SettingsRow label="Sort lists by">
          <SettingsSelect
            label="Sort lists by"
            value={sidebarSort.sort}
            options={SIDEBAR_SORT_OPTIONS}
            onChange={(value) =>
              setSidebarSort({
                sort: value as 'name' | 'open' | 'total',
                reverse: sidebarSort.reverse,
              })
            }
          />
        </SettingsRow>
        <SettingsRow label="Reverse list order">
          <SettingsToggle
            checked={sidebarSort.reverse}
            onChange={() =>
              setSidebarSort({
                sort: sidebarSort.sort,
                reverse: !sidebarSort.reverse,
              })
            }
            label="Reverse list order"
          />
        </SettingsRow>
        <SettingsRow
          label="Show deleted lists"
          description="Tombstones from other clients"
        >
          <SettingsToggle
            checked={showDeletedLists}
            onChange={toggleShowDeletedLists}
            label="Show deleted lists"
          />
        </SettingsRow>
      </SettingsSection>

      <SettingsSection id="tasks.navigation" label="Navigation" separated>
        <SettingsRow label="After creating a task">
          <SettingsSelect
            label="After creating a task"
            value={newTaskHighlight}
            options={[
              { value: 'stay', label: 'Stay' },
              { value: 'follow', label: 'Follow' },
            ]}
            onChange={(value) => {
              const v = value as NewTaskHighlight
              setNewTaskHighlight(v)
              setNewTaskHighlightState(v)
            }}
          />
        </SettingsRow>
        <SettingsRow label="Open in detail panel">
          <SettingsSelect
            label="Open in detail panel"
            value={newTaskFocus}
            options={[
              { value: 'stay', label: 'Stay' },
              { value: 'details', label: 'Details' },
            ]}
            onChange={(value) => {
              const v = value as NewTaskFocus
              setNewTaskFocus(v)
              setNewTaskFocusState(v)
            }}
          />
        </SettingsRow>
        <SettingsRow
          label="Shift+Enter follows new task"
          description="Overrides highlight preference for one-shot jumping"
        >
          <SettingsToggle
            checked={followOnShift}
            onChange={() => {
              const next = !followOnShift
              setFollowNewTaskOnShiftEnter(next)
              setFollowOnShiftState(next)
            }}
            label="Shift+Enter follows new task"
          />
        </SettingsRow>
        <SettingsRow
          label="Keep typing after commit"
          description="Return focus to the quick-add input after a stay-put commit"
        >
          <SettingsToggle
            checked={autoFocusQuickAdd}
            onChange={() => {
              const next = !autoFocusQuickAdd
              setAutoFocusQuickAdd(next)
              setAutoFocusQuickAddState(next)
            }}
            label="Keep typing after commit"
          />
        </SettingsRow>
      </SettingsSection>

      <SettingsSection id="tasks.zoom" label="Zoom" separated>
        <SettingsRow label="Sidebar zoom">
          <SettingsStepper
            label="Sidebar zoom"
            value={Math.round(zoom.sidebar * 100)}
            min={60}
            max={200}
            step={10}
            onChange={(v) => handleZoom('sidebar', v)}
            displayValue={pct(zoom.sidebar)}
          />
        </SettingsRow>
        <SettingsRow label="Task pane zoom">
          <SettingsStepper
            label="Task pane zoom"
            value={Math.round(zoom.tasks * 100)}
            min={60}
            max={200}
            step={10}
            onChange={(v) => handleZoom('tasks', v)}
            displayValue={pct(zoom.tasks)}
          />
        </SettingsRow>
        <SettingsRow label="Detail zoom">
          <SettingsStepper
            label="Detail zoom"
            value={Math.round(zoom.details * 100)}
            min={60}
            max={200}
            step={10}
            onChange={(v) => handleZoom('details', v)}
            displayValue={pct(zoom.details)}
          />
        </SettingsRow>
      </SettingsSection>

      <SettingsSection id="tasks.sync" label="Sync" separated>
        <SettingsRow label="Active list every">
          <SettingsSelect
            label="Active list sync cadence"
            value={String(activeSyncMin)}
            options={activeSyncOptions.map((m) => ({
              value: String(m),
              label: durLabel(m),
            }))}
            onChange={(value) => setActiveSyncMin(Number(value))}
          />
        </SettingsRow>
        <SettingsRow label="Other lists every">
          <SettingsSelect
            label="Other lists sync cadence"
            value={String(bgSyncMin)}
            options={bgSyncOptions.map((m) => ({
              value: String(m),
              label: durLabel(m),
            }))}
            onChange={(value) => setBgSyncMin(Number(value))}
          />
        </SettingsRow>
        <SettingsRow label="On open if older than">
          <SettingsSelect
            label="On-open freshness window"
            value={String(switchFreshMin)}
            options={switchFreshOptions.map((m) => ({
              value: String(m),
              label: freshLabel(m),
            }))}
            onChange={(value) => setSwitchFreshMin(Number(value))}
          />
        </SettingsRow>
      </SettingsSection>

      <SettingsSection id="tasks.row" label="Task row" separated>
        <SettingsRow label="Show task details">
          <SettingsToggle
            checked={showDetails}
            onChange={() => setShowTaskDetails(!showDetails)}
            label="Show task details"
          />
        </SettingsRow>
        <SettingsRow label="Show completed subtask count">
          <SettingsToggle
            checked={showCompletedCount}
            onChange={() => setShowCompletedSubtaskCount(!showCompletedCount)}
            label="Show completed subtask count"
          />
        </SettingsRow>
        <SettingsRow label="Show total subtask count">
          <SettingsToggle
            checked={showTotalCount}
            onChange={() => setShowTotalSubtaskCount(!showTotalCount)}
            label="Show total subtask count"
          />
        </SettingsRow>
        <SettingsRow
          label="Scroll headroom (rows)"
          description="Context rows kept above/below the selection during auto-scroll"
        >
          <SettingsStepper
            label="Scroll headroom"
            value={scrollHeadroom}
            min={SCROLL_HEADROOM_MIN}
            max={SCROLL_HEADROOM_MAX}
            step={1}
            onChange={(v) => setScrollHeadroom(v)}
          />
        </SettingsRow>
        <SettingsRow
          label="Reorder step (rows)"
          description="Rows Ctrl+↑/↓ moves the selected task in manual sort"
        >
          <SettingsStepper
            label="Reorder step"
            value={reorderStep}
            min={REORDER_STEP_MIN}
            max={REORDER_STEP_MAX}
            step={1}
            onChange={(v) => setReorderStep(v)}
          />
        </SettingsRow>
      </SettingsSection>

      <InactiveOpacitySettings
        scope="tasks"
        sectionId="tasks.focus"
        separated
      />

      <SettingsSection id="tasks.keybindings" label="Keyboard shortcuts" separated>
        <KeybindingEditor />
        {onShowKeybindings && (
          <button
            type="button"
            onClick={onShowKeybindings}
            className="block w-full px-3 py-2 text-left text-[11px] text-text-faint transition-colors hover:bg-surface-2 hover:text-text"
          >
            View all keyboard shortcuts…
          </button>
        )}
      </SettingsSection>

      <SettingsSection id="tasks.window" label="Window" separated>
        <OpenInWindowRow module="tasks" label="Open Tasks in new window" />
      </SettingsSection>

      <BlueprintsSettings forceOpen={false} />
    </>
  )
}
