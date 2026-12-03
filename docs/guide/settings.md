# Settings

Settings live in a dedicated **settings window** (`SettingsWindow`) with a
left-hand nav (`SettingsNav`) and grouped sections (`SettingsSection`,
`GlobalSettings`). Several modules also have their own quick popovers for
context-specific options. Preferences persist locally via
[`services/prefs.ts`](/architecture/services).

## Appearance

- **Theme & accent** — the Soft Focus theme comes in a warm neutral light
  mode and a matching warm charcoal/olive-neutral dark mode, with a single
  user-pickable accent colour ([`services/theme.ts`](/architecture/services)).
- **Light & dark tuning** — independent brightness and contrast sliders for
  the light and dark themes. Values are saved separately, snap to 5% steps,
  and preview immediately on the active theme. Contrast is applied around a
  mid-lightness pivot so text stays legible without a whole-page filter.
- **Inactive-zone fade** — panes you aren't focused on can dim to keep your
  attention on the active zone (`InactiveOpacitySettings`,
  `services/inactiveOpacity.ts`). Each module stores its own values: Tasks
  keeps the classic fade, while Contacts defaults to 100% (no fade).
- **Per-zone zoom** — each pane remembers its own zoom, adjusted with
  `Ctrl/Cmd` `+` / `-` / `0`.
- **Display scale** — two linked sliders control overall scaling:
  - **Interface scale** scales the top-left navigation group and the tasks
    sidebar together, so lists and the module switcher stay in proportion.
  - **Icon scale** scales all icons rendered through `AppIcon` and their
    button targets relative to the interface scale. Stored globally and
    previewed immediately. Both are clamped to 75–150% in 5% steps.

## Modules

**Module toggles** (`ModuleToggles`, `services/moduleFlags.ts`) turn the
Tasks, Calendar, and Contacts modules on or off. Disabled modules drop out of
the bottom-left module switcher. The **home view** (`HomeView`) is the landing
surface when no specific module is active.

## Task row display

**Task row settings** (`services/taskRowSettings.ts`) control how much each
task row shows — which fields and badges appear inline in the tree. Module
popovers such as `SortPopover`, `FilterPopover`, `SettingsPopover`, and
`SidebarSettingsPopover` expose the tasks-specific options.

## Unified General settings

The global settings window (`GlobalSettings`) now contains every module's
preferences in one place, organised in collapsible sections:

- **General** — shared sections: Appearance, Sync, Modules, Launch, Account.
- **Collections** — shared sidebar-folder behaviour: the delimiter that splits
  `Folder::Leaf` names and whether a trailing delimiter (e.g. `Work::`) becomes
  the **Main** child of the folder or stays as a standalone list.
- **Tasks** — display, lists, navigation, zoom, sync, task row, focus,
  keyboard shortcuts, window, and task blueprints.
- **Calendar** — display, birthday categories, timezone, weather (native
  source, external Yr/custom panel, hourly grid weather, condition tints, and
  optional stored history), zoom, sort, visible hours, and pop-out.
- **Contacts** — zoom, sync, sort, focus, and pop-out.

The left-hand navigation is grouped by module and can be expanded or collapsed.
Clicking a section expands it before scrolling, so the target content is always
visible.

## Per-module popovers

Tasks, Calendar, and Contacts also keep their own quick popovers for
context-specific options:

- **Tasks** — `SortPopover`, `FilterPopover`, `SettingsPopover`, and
  `SidebarSettingsPopover` expose task-specific options.
- **Calendar** — `CalendarSettingsPopover` covers calendar-view preferences
  (default view, visible calendars, overlays).
- **Contacts** — `ContactsSettingsPopover` covers address-book display
  options.

## Keybindings

The **keybinding editor** (`KeybindingEditor`, backed by
[`services/keybindings.ts`](/architecture/services)) lets you rebind the
Ctrl-prefixed command actions. The **keybindings modal** (`KeybindingsModal`)
is a quick cheat-sheet of what's currently bound. See the full
[keybindings reference](/reference/keybindings).

## Where settings are stored

All preferences are stored locally through the Tauri store plugin — nothing
about your configuration is synced to the EteSync server.
