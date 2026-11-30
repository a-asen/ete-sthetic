# TODO

Roadmap / backlog for ete-sthetic. Newest asks at the top.
See also: [`docs/task-item-options.md`](docs/task-item-options.md) (VTODO field
coverage worksheet) and [`docs/calendar-contacts-plan.md`](docs/calendar-contacts-plan.md)
(unified-client plan).

## Items

(none — the queued calendar UX batch all shipped; see below)


## Backlog (queued 2026-07-06)

### Undo/redo for items themselves (evaluate `Ctrl+Alt+Z` / `Ctrl+Alt+Y`)
**Ask.** Field-level undo/redo (`Ctrl+Z` / `Ctrl+Y`, plus `Ctrl+Shift+Z`) now
covers typing in task titles/notes, event titles/locations/descriptions, and
contact name/detail fields. The next step to evaluate is whole-item undo:
undoing a delete (or a move) of a task, event, or contact, possibly bound to
`Ctrl+Alt+Z` / `Ctrl+Alt+Y` so it doesn't collide with text editing.
**Notes.** Deletes are server-side (Etebase item tombstones), so undo must
re-create from a captured snapshot rather than un-delete in place; decide
whether restored items keep their original UID (conflict risk) or get a new
one. Needs a bounded per-module undo stack, a visible toast ("Deleted N
contacts — Undo"), and careful interaction with multi-select batch deletes
and the existing unsaved-changes guard.

### Task Blueprints — sync across devices (storage model "A")
**Task.** Blueprints currently live in `localStorage` (per-device, storage
model "B"): the config and the `lastSpawnedKey` idempotency marker are local,
so two devices each spawn today's instance independently (deduped only by the
deterministic VTODO uid `bp_<id>_<yyyymmdd>` + the secondary list-scan in
`runBlueprintSpawn`). For true multi-device use, move the blueprint config and
a per-day spawn log to a synced Etebase collection (or a well-known synced
item) so definitions and "already spawned this day" state are shared.
**Notes.** Keep the deterministic-uid + marker dedup as the last line of
defence. Watch for edit conflicts (two devices editing the same blueprint) and
clock/timezone skew on the day boundary. The spawn engine
(`services/blueprints.ts`), markers (`X-ETE-BLUEPRINT` / `-DATE`), and the
no-back-fill rule stay as-is; only storage/dedup change.

## Shipped

- [x] Same-module main/popout windows now stay fresh without a forced sync:
  successful task, event, and contact writes broadcast a lightweight
  collection-invalidation event through `services/windowSync.ts`; other
  windows delta-sync only collections they already have cached. Moves notify
  both source and destination, including partially-completed moves, while
  same-origin events are ignored and read-side syncs never re-broadcast.
  Also removed six non-visual lint issues (the remaining four are the older
  CalendarView/TaskTree effect-design cases).
- [x] Drag-resize/move on a *recurring* event now works end-to-end: the
  drag routes through the same this / this-and-following / all scope
  modal edits and deletes use (previously a drag wrote start/end
  straight onto the series base). "All events" applies the grabbed
  occurrence's time delta *and* the duration delta to the base (a
  drag-resize previously silently no-opped the duration half), and
  detached / new-series events resolve untouched patch fields against
  the base VEVENT so location/description/summary survive a
  times-only edit — combined with the alarms-inheritance from the
  reminders work in the same `patchToArgs`.
- [x] `t` tag menu on the highlighted task: plain `t` in the task tree
  opens an anchored popover for the cursor row — a filter/add field over
  the list's tag vocabulary with checkbox rows that toggle immediately
  (each toggle writes the VTODO `CATEGORIES` through the optimistic save
  path), Enter creates a typed new tag, and Backspace on an empty input
  removes the last tag. Trade-off: bare `t` was previously the typeahead
  letter in the task tree — it's now reserved; every other letter still
  typeahead (MainView's typeahead now skips TaskTree-consumed keys via
  `defaultPrevented`).
- [x] Event reminders in the composer: an **Add reminder** section adds
  any number of start-relative reminders (preset offsets or a custom
  amount), written as `DISPLAY` VALARMs so they sync to other clients.
  Works on recurring events too — editing *this* / *this-and-following*
  passes the alarms to the split event/series, and a drag/resize or field
  edit no longer risks dropping them. Imported absolute / `RELATED=END` /
  `EMAIL` alarms round-trip unchanged.
- [x] Calendar UX batch (plan: `docs/calendar-ux-batch-plan.md`):
  Enter toggles the ALL DAY checkbox; the composer's calendar picker
  scrolls with the highlight; Shift+←/→ (and toolbar ‹/›) carry the
  selected day to the next week so plain arrows no longer snap back;
  the extended-day drag preview follows the real drop past midnight;
  timed event blocks carry their calendar colour (tinted fill + edges);
  accent-soft is derived desaturated so the app no longer re-tints
  wholesale on accent changes; right-click on an event opens a context
  menu with Duplicate-to-calendar (fresh-UID clone, RRULE/alarms
  preserved, detached instances duplicated standalone); all-day bars
  are drag-resizable at their true edges in week/3-day view.
- [x] Text selection works in all editor fields: a global CSS rule forces
  `user-select: text` on `input`/`textarea`/`[contenteditable]` so an ancestor
  `select-none` (e.g. the task list `<ul>`, drag-resize guards) can't inherit
  into a field and block keyboard selection (`Shift+Home/End`,
  `Ctrl+Shift+←/→`), drag-select, and select-then-overtype in WebKitGTK.
  Restores normal writing in the task rename/detail, event composer, and
  contact editor.
- [x] Unsaved-changes guard on module switch: switching modules (top-bar
  switcher or `Ctrl/Cmd+Alt+←/→` / `1–4`) while a task / event / contact
  editor has unsaved edits now prompts **Save & switch / Discard / Keep
  editing** instead of silently dropping the in-progress item. Each editor
  self-registers a guard (`services/unsavedGuard.ts`); App intercepts the
  switch. Save respects editor validation (e.g. an event still needs a title —
  a blocked save keeps you put). Not wired to cross-module "reveal" jumps
  (Ctrl+K meta-search, birthday→contact) or the uncommitted quick-add line yet.
- [x] Native spell-check on prose fields (webview `spellCheck` + OS
  dictionary/squiggles): task title (quick-add, inline rename, detail Title),
  task Notes/Comment, event Title/Description, contact Note, and blueprint
  name/description. Deliberately off for structured/proper-noun fields (dates,
  email, URL, hex, categories, location, contact name parts, blueprint title
  template + subtask titles that carry `{tokens}`). Bundled-dictionary /
  personal-word-list path left as a future option if the OS dictionary proves
  insufficient.
- [x] `Ctrl+↑/↓` bulk sibling reorder: slots the selected task N rows within
  its group in one keystroke (clamped to the ends), under manual sort only —
  otherwise falls back to the existing page-selection. Step configurable in
  the tasks settings (default 5, range 2–50); reuses `commitSiblingOrder`.
- [x] Task list create / inline-rename / delete (sidebar + `n`/`F2`/`Del`).
- [x] Full VTODO field model + basic/advanced detail panel.
- [x] Priority `0–9` hotkeys + card priority tint.
- [x] Per-zone zoom (sidebar / tasks / details) with memory.
- [x] #3 Sort popover: `Enter` confirms and returns focus to the task list.
- [x] #5 `←/→` move focus between buttons in the confirm modal.
- [x] #7 `Ctrl/Cmd+A` on the selected task starts inline rename (F2 alias).
- [x] #8 Stronger fade for out-of-focus zones.
- [x] Visible "delete this list" button in the sidebar header (was
      keyboard-only via `Del`).
- [x] Entering a list (`→`/`Enter`/`t`) now selects the first task instead
      of landing selection-less.
- [x] ConfirmModal traps `Tab` focus between its two buttons.
- [x] `Ctrl+←/→` are a zone meta-navigator (sidebar ↔ tasks ↔ details);
      never expand/collapse the tree.
- [x] `Enter` cycles task status (same as `Ctrl+Enter`).
- [x] Saving a detail edit returns to the list immediately; the row shows
      a "saving…" marker until it syncs.
- [x] ConfirmModal buttons have a visible focus ring (keyboard focus was
      invisible — felt like arrows/Tab did nothing).
- [x] Fixed double task-list creation (Enter + unmount-blur double submit).
- [x] Sidebar icons disambiguated: eye = show/hide deleted, trash = delete.
- [x] ConfirmModal `←/→/Tab` cycle (toggle) between buttons — no dead state.
- [x] `Ctrl+Enter` opens the detail panel (Enter cycles status now).
- [x] Opening a sort popover focuses it + un-fades its zone.
- [x] Sidebar type-to-search: a–z/0–9 jump/cycle lists; alphanumeric
      task-view shortcuts no longer fire while the sidebar is focused.
- [x] Selection indicator is now a symmetric inset border (was an
      asymmetric inset ring).
- [x] `+` from "none" priority now goes to *low* first (then steps up),
      including phone mode (None→Low→Med→High).
- [x] Change a list's colour from the app (sidebar header palette popover:
      preset swatches, full RGB/hex picker, and "default"/clear).
- [x] Default-selected list is now the first in the *sorted* sidebar
      order (was raw server order).
- [x] #16 Completion timestamp shown read-only in the detail panel's
      Advanced section (data was already recorded by `updateVTodo`).
- [x] Malformed items are no longer silently dropped: lenient parse
      (strict → wrap bare VTODO → regex-recover), a "⚠ unreadable" row,
      and a raw-iCal editor (save bypasses the patch path) so a broken
      task can be viewed and hand-fixed instead of lost.
- [x] Confirmed: COMPLETED timestamp is already written on completion and
      cleared when cycled off (`updateVTodo`). Not yet shown in the UI —
      see queued #16.
- [x] Moving a parent carries its children: `buildTree` also resolves
      `RELATED-TO;RELTYPE=CHILD` (some clients write the hierarchy that
      way), so subtrees nest → `m`-move takes the whole subtree and
      priority sort stays hierarchical. Tree recursion is now cycle-safe.
      (Likely the real cause behind queued #4 & the "children don't move"
      report — a link-resolution gap, not a sort/move-logic bug.)
- [x] Detail panel is one notch less faded when unfocused (more visible
      while working in tasks); sidebar/tasks fades unchanged.
- [x] `Ctrl+←/→` in any text field is native word-jump (rename / inline
      create / detail inputs); zone meta-nav only fires outside fields.
- [x] Starting another create while one is in progress now auto-commits
      the in-progress one (blur=save path) instead of silently dropping
      it on unmount. (User chose auto-commit over a confirm modal, since
      the modal's focus-grab conflicts with blur=save.)
- [x] #9 Custom accent colour: toolbar popover (presets + RGB/hex +
      theme-default), persisted, applied pre-mount via inline
      `--color-accent` / derived `--color-accent-soft` (no flash).
- [x] #6 Writing-mode indicator: a fixed "✎ Editing — Esc/Enter to exit"
      pill appears whenever a text field is focused (EditModeIndicator).
- [x] Hardened move: after the source delete, verify via fresh
      `sourceIm.fetch` that each item is actually tombstoned (one retry,
      then throw a clear "move incomplete" error instead of assuming
      success). On success, invalidate the source snapshot/stoken so this
      app never re-shows moved items from a stale cache. (Phone clients
      still apply the deletions on their own sync cadence — out of our
      control — but a real delete failure is now caught, not silent.)
- [x] Root-caused the "moved here but still on phone" duplicates:
      handleMovePick's `catch`/`finally` started with
      `if (cancelledRef.current) return`, so if the source delete threw
      while the component was cancelled (e.g. list switched) it swallowed
      BOTH the rollback and the error — source items optimistically
      removed from view forever, dest copies created, server source
      never deleted → permanent cross-client ghost. Fixed: errors always
      surface; the source snapshot is ALWAYS invalidated in `finally`
      (fs op, unmount-safe) so the source re-syncs from the server and a
      half-completed move can never leave a silent ghost again.
- [x] Sidebar "sync all lists" button (bounded concurrency, spins +
      shows count while syncing) and a per-list syncing spinner in the
      sidebar that lights up whenever a list is being pulled — from any
      trigger (active refresh, prefetch, sync-all, post-move re-sync).
- [x] #14 ConfirmModal renders at the zoom of the zone it came from
      (task delete→tasks, list delete→sidebar, save-changes→details).
      (zoom-% readout still deferred until a settings panel exists.)
- [x] #13 Optimistic list create (placeholder row + "syncing" badge
      until the server confirms) and delete (row badged "syncing" until
      confirmed); reconciles on success, rolls back + errors on failure.
      Placeholders aren't selectable/renamable and don't affect keyboard
      nav/typeahead.
- [x] #10 Native-style right-click menus (ContextMenu component:
      keyboard-navigable, esc/click-away/scroll/blur close, viewport
      clamp). Wired on task rows (new subtask / move / priority /
      delete), sidebar list rows (new / rename / recolour / delete) and
      the sidebar blank area (new list); browser menu suppressed on
      those surfaces only (inputs keep native copy/paste).
- [x] #11 Drag a task row onto a sidebar list to move its whole subtree
      there. Task rows are draggable (carry the VTODO uid via a custom
      mime); valid list rows highlight on drag-over; drop reuses the
      hardened/verified move path (no picker modal). handleMovePick was
      refactored to share `performMove` with the drag drop. Invalid
      targets (same list / placeholder / tombstone) reject the drop.
- [x] #1 Root new-task input renders as a centred compose box
      (max-width, mx-auto, bordered surface) in the task pane; subtask
      creates stay inline at their indent.
- [x] Clicking the sidebar "Lists" header (or the collapsed chevron)
      focuses the list selection (focusZone='sidebar').
- [x] Settings menu: new SettingsPopover (gear button) consolidates the
      low-frequency view controls — hide completed, phone-friendly
      priority, dark/light theme, accent colour (presets+hex+default),
      task card size — removed from the crowded task header. (Also a
      natural home for the deferred #14 zoom-% readout — now shown.)
- [x] Offline collection-list cache: persist the list; on a failed
      listCollections fall back to it (no snapshot prune offline) so the
      sidebar still renders, with a prominent persistent "Offline …
      changes won't sync" top banner + Retry.
- [x] Click anywhere in the list pane focuses it (not just the title).
- [x] Sync is staleness-gated + background-continuing (switching lists
      no longer restarts/aborts a sync).
- [x] Adaptive sync: per-list sync button on every sidebar row; active
      list refreshes on a fast cadence, other lists on a slow one, and
      opening a list background-syncs it only if older than a freshness
      window. All three intervals configurable in the settings menu
      (Active list every / Other lists every / On open if older than).
- [x] Sidebar settings menu (gear) for the list view: sort lists +
      reverse + show-deleted, decluttered out of the sidebar header.
      Per-list delete/recolour buttons removed (already in the row
      right-click menu); sync-all + new-list stay inline.

## Polish & fixes (queued 2026-05-18)

### 1. Centre the "add task" affordance — ✅ done
**Task.** The inline new-task input currently renders flush at the top-left
of the task pane; make it visually centred in the task view so it reads as a
deliberate "compose" surface, not a list row.
**Plan.**
- `InlineCreate` in `src/components/TaskTree.tsx` is the row; root creation is
  injected at the top of the list by `handleStartCreateRoot` in MainView.
- Centre horizontally (max-width + `mx-auto`) and lift it visually (border /
  surface-2 background) when it's a *root* create; keep child creates inline
  at their indent so the tree still reads.
- Confirm it doesn't break the depth-based `paddingLeft` for subtask creates.

### 2. `Ctrl+→` while writing a subtask should follow the NEW task — ✅ done
**Task.** Creating a subtask then pressing `Ctrl+→` opens the *parent's*
detail panel instead of the subtask being written.
**Plan.**
- MainView's `Ctrl/Cmd+ArrowRight` handler enters details for
  `selectedTaskUid`, which is still the parent during an open `InlineCreate`.
- On `Ctrl+→` while a create is in progress (`creating` state set): commit the
  inline create first (reuse `handleConfirmCreate`, which already selects the
  new task via `setSelectedTaskUid(newItem.todo.uid)`), then enter details for
  that new uid. If the input is empty, cancel instead of creating.

### 3. Sort popover: `Enter` confirms and returns to the task items — ✅ done
**Task.** In sort (`s`), confirming a sort with `Enter` should close the
popover and move focus back to the task list. Today it stays open.
**Plan.**
- `src/components/SortPopover.tsx` + the `s` handler / `sortOpen` state in
  MainView. On `Enter` (commit) call `onClose()` and `setFocusZone('tasks')`.
- Mirror for the sidebar sort popover for consistency.

### 4. Strictly hierarchical priority sort — ⚠ investigated, no code bug
**Task.** A low-priority parent is being pulled into the high-priority group
because it has a high-priority subtask. Sorting must be *per-sibling-group*:
a node's position among its siblings depends only on its own priority;
descendants only reorder within their own sub-branch.
**Plan.**
- Audit `buildTree` (`src/services/tree.ts`) + `comparatorFor`
  (`src/services/sort.ts`): `sortRecursive` should sort each `children`
  array by the node's own key, never bubbling a descendant's priority up.
- Reproduce with a low parent + high child; if the regression is in the
  visible flatten (`flattenVisible`) or a grouped view, fix there. Add the
  case to any sort reasoning notes.
**Finding (investigated):** `buildTree` already sorts roots by each
root's *own* priority and `sortRecursive` sorts each node's `children`
by *their own* keys; `comparatorFor('priority')` reads only
`node.todo.priority` — no descendant aggregation anywhere. So the sort
is already strictly per-sibling-group. The reported symptom is therefore
**not a sort bug** but almost certainly a parent/child *link-resolution*
issue: if a subtask's `RELATED-TO;RELTYPE=PARENT` doesn't resolve (parent
in another list, non-PARENT reltype, or — post broken-item work — a
parent that got a synthetic `broken-…` uid the child can't match), the
subtask becomes an orphan **root** and sorts by its own (high) priority,
appearing away from its low-priority parent. Next step is to look at the
actual offending items (raw `RELATED-TO`) rather than change correct sort
code. Left open pending that data.

### 5. Arrow keys in the delete confirm modal — ✅ done
**Task.** `ConfirmModal` only responds to `Tab`; `←/→` do nothing and focus
always starts on Cancel. Keep Tab, add `←/→` to move between buttons.
**Plan.**
- `src/components/ConfirmModal.tsx`: add a keydown handler mapping
  `ArrowLeft`/`ArrowRight` to focus Cancel / Confirm respectively (clamp, no
  wrap). Keep initial focus on the safe action (Cancel) for destructive.

### 6. Clear "writing mode" vs "navigation mode" indicator — ✅ done
**Task.** When an input is capturing keys (new task, rename, sidebar
create/rename, detail fields) it isn't obvious the keyboard is "locked" into
text entry vs tree navigation.
**Plan.**
- Add a shared visual: strong accent ring on the active capturing input
  **plus** a small global mode pill (e.g. bottom-right "✎ EDITING — Esc/Enter
  to exit") shown whenever a tracked text input is focused.
- Drive it off focus/blur of the known inputs (TaskTree `InlineCreate` &
  rename, sidebar create/rename, DetailPanel fields). One small
  `EditModeIndicator` component fed by a focus listener.

### 7. `Ctrl+A` on a task item enters rename (same as `F2`) — ✅ done
**Task.** Add `Ctrl/Cmd+A` as an alias for `F2` (start inline rename) on the
selected task.
**Plan.**
- The TaskTree key handler bails on modifier chords; MainView owns Ctrl
  combos. Add `Ctrl/Cmd+A` in MainView's global handler: when
  `focusZone === 'tasks'` and a task is selected, trigger rename.
- Needs a way to start editing from MainView — add an `onRequestRename`
  imperative/prop or a `renameRequestUid` prop TaskTree watches to set
  `editingUid`. `preventDefault` so it doesn't select-all.

### 8. Stronger fade for out-of-focus zones — ✅ done
**Task.** Inactive zones (sidebar `opacity-80`, tasks `opacity-60`, detail
`opacity-60/80`) are still too visible; deepen the de-emphasis.
**Plan.**
- Lower the inactive opacities in MainView (`<aside>`, `<main>`) and
  `DetailPanel` (collapsed/unfocused states) — try ~`opacity-40` for the
  task/detail panes and ~`opacity-50/60` for the sidebar; keep transitions.

### 9. Custom accent colour option — ✅ done
**Task.** Let the user pick their preferred contrast/accent colour (presets +
custom hex), persisted, applied app-wide.
**Plan.**
- Extend `src/services/theme.ts`: store an accent value; on apply set
  `--color-accent` and a derived `--color-accent-soft` (hex → `rgba(...,0.14)`)
  on `document.documentElement` (synchronous pre-mount, like theme, to avoid
  flash).
- UI: a small swatch row + custom hex input near the theme / phone-priority
  toggles. A few curated presets so it stays "aesthetic".

### 10. Native-style context menus (replace browser menu) — ✅ done
**Task.** Right-click should show app-relevant menus, not the webview default.
Sidebar empty area → "New list"; on a list → Rename / Delete. Task pane → the
task actions (new, rename, delete, move, priority).
**Plan.**
- New lightweight `ContextMenu` component: absolute-positioned at the cursor,
  closes on click-away / `Esc` / scroll, arrow-key navigable.
- `onContextMenu` handlers (with `preventDefault`) on sidebar rows + empty
  area and task rows; build the item list from existing handlers
  (`startCreateList`, `startRenameList`, `setDeletingList`,
  `handleDeleteRequest`, `setMoving`, `handleChangePriority`).
- Medium effort; do the menu primitive once, reuse per surface.

### 11. Drag a task onto a list to move it there — ✅ done
**Task.** Drag a task (and its subtree) from the task pane onto a sidebar
list to move it to that collection.
**Plan.**
- HTML5 DnD: task rows `draggable`, sidebar list rows as drop targets;
  highlight the hovered target list.
- On drop: `moveTasksToCollection(activeUid, targetUid,
  collectDescendantItemUids(node))` — reuse the `handleMovePick` path; VTODO
  uids are preserved so the subtree's parent/child links survive.
- Independent of the deferred *intra-list* manual-order DnD (this is a
  cross-list move and needs no ordering store).

### 12. Calendar popover for due / start dates — ✅ done
**Task.** When setting a due (or start) date in the detail panel, offer a
month calendar grid the user can navigate with the arrow keys instead of the
raw native date input. Bias selection toward near-future dates (the common
case for a task deadline).
**Plan.**
- New `CalendarPopover` component: month grid, `←/→/↑/↓` move by day/week,
  `PageUp/PageDown` by month, `Enter` selects, `Esc` closes; opens anchored
  to the Due/Start field in `DetailPanel.tsx`.
- Initial focus = current value if set, else today (so "future" dates are
  one keystroke away). Keep the existing `<input type=date>` as a fallback /
  for typing; the popover is an enhancement layered on top.
- Reuse the `splitIcalDateTime` / `toDateValue` helpers already in
  `DetailPanel` so the time-of-day field and date-only vs date-time
  semantics are unaffected.
- Note: overlaps conceptually with the calendar (VEVENT) module being built
  in the `worktree-calendar` branch — check whether a shared month-grid
  primitive should come from there before duplicating.
**Outcome.** New `src/components/CalendarPopover.tsx`: a 6×7 month grid
with `←/→/↑/↓` (day/week), `PageUp/Dn` (month, `Shift` = year), `Home/End`
(week edges), `t` (today), `Enter`/click to commit, `Esc` to close. The
calendar (VEVENT) module's `MonthGrid` is too event-specific to reuse, but
its `caldate.ts` date helpers (`monthGridDays`, `addDays`, `sameDay`, …)
are shared. A calendar-icon toggle sits next to each Due/Start date input;
the popover is `absolute`-anchored to the field row, `scrollIntoView`s on
open (the Start field sits low in the scrolling panel), and commits the
same `YYYY-MM-DD` string the native input would — so `buildPatch` /
date-only-vs-date-time semantics are untouched. Cursor lands on the
current value or today. `role="dialog"` makes MainView's & DetailPanel's
global key handlers stand down while it's open.

### 13. Optimistic list create/delete with a "syncing" badge — ✅ done
**Task.** Creating a list should show it in the sidebar immediately with a
"syncing…" indicator until the server confirms; deleting one should likewise
show "syncing…" on that row until the server confirms.
**Plan.**
- `createCollection`/`deleteCollection` currently await the server before the
  sidebar refreshes. Add an optimistic overlay: a `syncingListUids` set (+ a
  pending-create placeholder `CollectionInfo` with a temp uid) merged into
  `sortedCollections` for render.
- On success, `refreshCollections()` reconciles (replace temp uid / drop
  deleted). On failure, remove the optimistic entry and surface `listError`.
- Reuse the row layout; show the same "saving…"-style badge used on task
  rows. Watch the load effect's orphan-prune so it doesn't nuke the
  optimistic placeholder mid-flight.

### 14. Modal zoom parity + zoom % in settings — ✅ done
**Task.** The confirm/delete modal should render at the same zoom as the zone
it was triggered from. Also expose the current zoom level as a % (a future
settings menu).
**Plan.**
- Pass a `zoom` prop to `ConfirmModal` and apply CSS `zoom` to its inner box;
  the caller passes the relevant zone factor (task delete → tasks zoom, list
  delete → sidebar zoom, save-changes → details zoom).
- Settings menu doesn't exist yet — defer the % readout to that. When built:
  small panel listing the three zone zooms with +/-/reset and a numeric %.
**Resolution (follow-up).** `SettingsPopover`'s "Zoom" subsection now
shows three +/-/reset rows (Sidebar / Task pane / Detail) with a
clickable percentage in the middle that resets the zone on click — so
both halves of the original item are in.

### 15. Discoverable task-card size control (PRIORITY) — ✅ done
**Task.** Make resizing the task cards as discoverable as the
sidebar/detail. Card size today = the tasks-zone zoom (focus tasks, then
`Ctrl/Cmd +/-/0`); the user wants an obvious affordance, not just a hotkey.
**Plan.**
- Confirm tasks-zone zoom is working (it is: CSS `zoom` on `<main>`, persisted).
- Add a visible control: a small "A−/A+" (or zoom) cluster in the task-pane
  header that calls `adjustZoom('tasks', …)`, mirroring how the sidebar has a
  drag handle. Optionally a drag handle / +/- on each pane for parity.
- Decide: keep keyboard `Ctrl+±` as the power path, header buttons as the
  discoverable one. (Marked PRIORITY by the user.)

### 16. Show the completion timestamp in the detail panel — ✅ done
**Task.** The `COMPLETED` time is already stored (and cleared on cycle-off);
surface it read-only in the detail panel when the task is completed.
**Plan.**
- `parseVTodo` doesn't read `COMPLETED` into the model yet — add
  `completed?: string` to `VTodo`, parse it, and render it (read-only,
  "Completed: <date>") in DetailPanel's Advanced/Basic section when present.
- No write path needed; `updateVTodo` already manages the property.

## Tracked elsewhere

- [x] Manual ordering + `Shift+↑/↓` reorder + drag-to-position / `Shift+←/→`
      indent-outdent — **done**. Per-list manual-order store now lives in
      the VTODO itself: `X-APPLE-SORT-ORDER` (the de-facto cross-client
      ordering key) is parsed into `VTodo.sortOrder`, written via a new
      `VTodoPatch.sortOrder`, and therefore **synced across devices** like
      any other task field. A new `'manual'` `TaskSort` (sort popover +
      `comparatorFor`) orders ascending by `sortOrder`, sending
      never-ordered tasks to the bottom in created order so a freshly
      switched list reads as "created order" until the user moves a row.
      `Shift+↑/↓` swaps the selected task with its adjacent sibling (in the
      *full* tree, so hidden siblings keep a coherent position);
      drag-to-position drops a row onto the top/bottom half of a sibling
      row (insertion-line indicator, same-parent only). Both funnel
      through `commitSiblingOrder`, which normalizes the group to
      sequential values and persists only the rows that actually changed
      (optimistic, per-row rollback). Indent/outdent was already shipped
      via `Alt+←/→` (the `Shift+←/→` half is the same operation under a
      different chord). The referenced "tree-UX backlog memory" never
      existed; the store was designed fresh here, synced per the
      local-first model.
- [x] Fill in [`docs/task-item-options.md`](docs/task-item-options.md) — which
      remaining VTODO fields (recurrence, alarms, …) are worth adding.
      Notes column scored ✅/◑/⊘ with rationale; "Recommended next batch"
      block calls out DTSTART, URL, DUE-with-time, CONTACT as the
      low-effort wedge wins, with RRULE queued as the bigger next step.
      "Your call" stays open for you to override any of the calls.
- [x] Unified EteSync client (calendar + contacts) —
      [`docs/calendar-contacts-plan.md`](docs/calendar-contacts-plan.md).
      Calendar shipped earlier; contacts module added 2026-05-22 (see the
      "Contacts module" entry below). All three EteSync data types are now
      handled in one app — the original "one window" goal.
- [x] Tree-UX: coordinated subtree fade. Completing tasks under Hide-done
      no longer blinks each row out on its own 5s timer. A completed task
      lingers solid for the grace window, then fades over `FADE_MS`; a
      completed parent's fade is staggered `CASCADE_STEP_MS` after its
      completed children's, so a finished branch clears bottom-up.
      `recentlyCompleted` (kept rows) + `fadingUids` (rows mid-fade, armed
      by precise per-uid timers) in `MainView.tsx`; `TaskTree` takes
      `activelyFading` for the fade visual. `markRecentlyCompleted` builds
      the tree via `buildTree` (PARENT+CHILD reltypes, cycle-safe) and is
      subtree-status-aware: a completed task with an open descendant isn't
      scheduled to fade (it stays via the surviving-descendant rule) and
      is pulled into the cascade only once that last descendant completes
      — so a completed parent no longer fades-and-pops or blinks out
      ungracefully. `clearRecentlyCompleted` un-cascades: un-completing a
      task also cancels every ancestor that was fading on the assumption
      the branch was done.
- [x] Tree-UX: per-branch reveal of completed subtasks. Under Hide-done, a
      parent with hidden completed descendants shows a check-count control
      on its row; clicking it expands the parent and reveals that branch's
      completed tasks inline (to inspect/uncheck them) without un-hiding
      completed tasks anywhere else. Structural, not a sticky keep-set:
      `applyFilter` takes `revealedBranches` and carries an `underRevealed`
      flag down the walk so completed nodes under a revealed parent pass
      the filter. `revealedBranches` state in `MainView` (transient — reset
      on list switch / Hide-done off); `branchDoneHidden` counts each
      row's hidden-completed descendants. Reveal and the fade cascade are
      kept mutually exclusive: `markRecentlyCompleted` skips a fade for a
      task pinned by a revealed ancestor, and a branch cascading out drops
      its reveal so it can actually leave.
- [x] Contacts module (vCard) shipped 2026-05-22 — `ContactsView` + a
      hand-rolled `services/vcard.ts` parser/serializer (no new deps;
      handles vCard 3.0 + 4.0, preserves unmodelled properties like PHOTO
      and X-* verbatim across an edit). Mirrors the calendar module's
      architecture: `etebase.ts` gains `listAddressBooks` /
      `listContactItems` / `createContact` / `updateContact` /
      `deleteContact` + `createAddressBook`; `contactsnapshot.ts` for
      cold-start disk cache; `contactstore.ts` for warm-remount in-memory
      cache. UI: address-book sidebar (create / rename / delete via
      right-click context menu), searchable contact list, view card with
      avatar (photo fallback → coloured initials), full editor for FN /
      N / ORG / TITLE / emails / phones / URLs / addresses / BDAY / NOTE /
      categories. Keyboard: `n` new, `/` search, ↑/↓ navigate, Del
      delete, Esc cancel. `App.tsx` lazy-loads the module behind the
      bottom-left switcher alongside Tasks and Calendar.

## Polish & fixes (queued 2026-05-22)

### Detail-panel breadcrumb wording — ✅ done
The trailing "› this task" in the detail panel's ancestor breadcrumb
reads weirdly — the user is already in the detail, so labelling the
current item "this task" is redundant. Decide between dropping the
trailing chip entirely (just show ancestors), bolding the parent's name,
or replacing "this task" with the actual task title.
**Resolution.** Dropped the trailing chip + separator entirely
(`DetailPanel.tsx`). The Title input directly below the breadcrumb is
already the current task's name, so the chip was pure redundancy.

### Ellipsis should scale with width — ✅ done
Long task titles truncate with `…`, which is fine — but the truncation
cutoff is the same regardless of pane width. Make the `text-truncate`
cap responsive to the available width so a wider task pane shows more
characters before clipping.
**Resolution.** Breadcrumb ancestor chips changed from `max-w-[10rem]`
(a fixed 160px) to `max-w-[60%]` of the breadcrumb container, so each
chip scales with the detail pane's width as the user resizes it.

### "Editing" indicator placement + dismissibility — ✅ done
The fixed "✎ Editing — Esc/Enter to exit" pill (`EditModeIndicator`)
currently sits at the bottom of the screen, where it overlaps / sits
above the detail panel's Cancel / Save footer. Two changes:
- Move it to a less-conflicting position — the user suggests **centred
  horizontally** so it's out of the way of action bars.
- Give it an `×` close button so the user can dismiss it for the
  remainder of the session if it's in the way.
**Resolution.** Moved to bottom-centre (`bottom-3 left-1/2
-translate-x-1/2`) so it stays out of the way of zone footers in the
corners; added an `×` close button (and dropped `pointer-events-none`
so it's clickable) that dismisses the pill for the session, persisted
via `sessionStorage` so a quick reload doesn't bring it back. The
durable opt-out belongs to the "Hint opt-out" item below.

### More guidance hints — ✅ infrastructure + first cuts
Add discoverable hints (tooltips / inline tips / a first-run callout)
to surface the keyboard-first features that aren't obvious from looking
at the UI — e.g. `/` to search, `n` to create, `g t` / `g c` / `g k`
for module switching, `Ctrl+Enter` for the detail panel, etc.
**Resolution.** New `services/hints.ts` + `components/Hint.tsx`. The
service exposes `readHintsEnabled` / `setHintsEnabled` (global on/off
under `ete-sthetic.hints.enabled`, default on) and `dismissHint(id)` /
`isHintDismissed(id)` (per-hint under
`ete-sthetic.hints.dismissed.<id>`). Both fire a custom
`HINTS_CHANGED_EVENT` on `window` so subscribers update without
prop-drilling state. The `<Hint id="...">` component renders nothing
when either layer is off, otherwise wraps its children with a
dismiss-`×` that calls `dismissHint`. Two concrete uses landed: an
empty-list card in the tasks pane (`Ctrl+N` to add · `?` for
shortcuts) and an empty-detail card in contacts (`/` to search ·
`Ctrl+L/T/E` to switch zones). The earlier `n` / `g t/c/k` examples
in the original ask aren't wired — bare `n` was removed when shortcuts
were Ctrl-prefixed, and the module-switching chord doesn't exist yet.
Wiring more hints is a paint-by-numbers iteration when other features
need surfacing.

### Hint opt-out — ✅ done
Hints from the above must be possible to disable globally. A toggle in
the settings popover ("Show usage hints") that flips a persisted
boolean, plus a per-hint dismiss (the `×`) that remembers itself.
**Resolution.** Both layers landed with the hints infrastructure above.
"Show usage hints" appears in a new **Help** subsection in BOTH the
tasks `SettingsPopover` and `ContactsSettingsPopover` — toggling
either one fires `HINTS_CHANGED_EVENT` and the other popover's switch
mirrors via a `useEffect` listener, so the on/off state stays in
lockstep across modules. Per-hint `×` is built into the `<Hint>`
component and persists to localStorage so a one-off tip the user has
read doesn't come back next session.

## Contacts polish (queued 2026-05-22)

Targeted feedback against the freshly-shipped contacts module.

### Discoverable address-book rename — ✅ done
Rename exists today but is right-click-only — the user didn't realise it
was there. Surface it with a visible affordance: e.g. an inline F2 alias
on the focused row, a hover-only pencil icon, or a small per-book
settings popover (mirroring the tasks sidebar's gear). Keep the
right-click path as the secondary route.
**Resolution.** Added a hover-revealed pencil button on each book row
(`opacity-0 group-hover:opacity-100` so it stays out of the way until
the row is hovered or focused). Click → enters inline rename mode for
that book. The right-click "Rename" menu item is unchanged. The book
row's outer element was changed from `<button>` to a
`<div role="button" tabIndex={0}>` with Enter / Space handlers so the
pencil can be a real nested `<button>` without invalid-HTML
button-in-button nesting.

### Visible sync status — ✅ done
Currently a tiny `↻` spinner appears on a syncing row and that's it.
Show more: per-book "last synced X ago", a global "all synced" / "1
syncing…" / "1 failed" line, and a clearer affordance after a sync
error (the toast hides quickly). Mirror the tasks sidebar's
sync-all + per-list cadence indicator pattern.
**Resolution (initial cut).** Active book's last-successful-sync time
shows in the contact-list header subtitle as "Synced HH:MM" (absolute
time, no drift). Cycles to "Syncing…" while a sync is in flight and
"Never synced" before the first one ever lands. Persisted via a
`lastSyncedAt: Map<string,number>` in `ContactMemory` so it survives
module switches.
**Resolution (this iteration).** Added `errorByBook: Map<string,
string>` so per-book sync failures linger instead of being clobbered
by the next transient error. The subtitle now appends global tallies:
`· Syncing N others…` (when books besides the active one are mid-
sync, derived from `syncing.size − active-is-syncing`) and
`· N failed` (`text-danger`, with a tooltip pointing the user at the
per-book ⚠ icons). Each book row carries a `⚠` button after its name
when `errorByBook.has(uid)` and it isn't currently syncing; clicking
the warning re-surfaces that book's failure in the main error banner
prefixed with the book name. The warning stays until that book's
next successful `syncBook` (which clears the map entry) — no more
silent failures behind newer ops.
**Sync-all button + per-book stamp — ✅ done.** The inline sync-all
mechanism (already registered with the global pill) was lifted into a
shared `syncAllBooks` callback and surfaced as a visible button in the
contact-list header next to the single-book `↻` — same spinning SVG +
in-flight count the tasks sidebar uses, disabled while any sync runs.
Each address-book row now also carries a compact "synced N ago" stamp
(`compactSyncAge`, exported from `syncStatus.ts` and shared with a 30s
clock tick), faded out on hover so the rename pencil takes its place,
and suppressed while that book is syncing or showing a `⚠` failure.

### Adaptive (relative) sync for address books — ✅ done
Contacts currently syncs the active book on open + on the manual
refresh button. Match the tasks module's adaptive cadence: the active
book on a fast interval, other books on a slow one, opening a book
triggers a delta sync only if its snapshot is older than a freshness
window. Configurable from a contacts settings popover.
**Resolution.** Three persisted prefs (`ete-sthetic.contacts.{active,
bg,switchFresh}SyncMin`) with the same option grids the tasks module
uses (active `0,1,5,15,30,60`min · other `0,30,60,240,720,1440`min
· freshness `0,15,30,60,240`min) and the same defaults (5 / 240 / 60).
Two periodic effects run alongside the existing on-mount sync: one
refreshes the active book on the fast cadence, another scans the
other books on the slow cadence and re-syncs any whose `lastSyncedAt`
is older than the window. Both read from `getContactMemory()` rather
than closure state so they don't restart on every `lastSyncedAt`
update. `selectBook` now gates its delta sync on the freshness window
(special-casing "Always" = 0min, cold-cache loads, and the post-
snapshot stamp) so cycling between books doesn't hammer the server
when they're all already fresh. Three labelled selects landed in the
ContactsSettingsPopover under a new "Sync" subsection — widened the
popover from `w-64` to `w-72` to fit them comfortably.

### Enter on a contact opens the detail — ✅ done
Today ↑/↓ moves the selection and the detail card on the right updates
live, but Enter does nothing on a row. Two reasonable interpretations:
either (a) Enter starts edit mode for the selected contact (matches
"open" as in "open for editing"), or (b) Enter moves keyboard focus
into the detail pane so its Edit / Delete buttons become reachable.
Pick one — probably (a), matching how the tasks list cycles status on
Enter and Ctrl+Enter opens detail.
**Resolution.** Picked (a) — pressing Enter on the selected contact
calls `startEdit()`, so the detail pane swaps into the editor for that
contact. The keyboard effect's deps array picks up `startEdit`.

### Richer hover preview in the contact list — ✅ done
The list pane shows avatar + name + a one-line subtitle, leaving lots
of empty horizontal space. On hover (or for the focused row), show
more — e.g. all emails, all phones, an org line — either inline (the
row expands a little) or as a side preview. The pane is wider than the
content needs; use it.
**Resolution.** Picked "always show more inline" over a hover popover —
mouse jitter / chasing-target reflow makes hover-expand awkward, and
the user's underlying ask ("there is not much else to use the space
for") fits an always-on layout better. Each contact row now shows up
to three lines: name, then **org or title** when present, then a
compact **first email · first phone** line. Lines are skipped when
their underlying field is empty, so bare contacts still render
compactly — no fixed reserved height. Avatar bumped 32→36px to balance
the multi-line text column. `subtitleOf` helper retired since it
collapsed all of this into one line.

### Resizable / zoomable contact panes — ✅ done
The contacts view has fixed widths for the address-book sidebar (w-52)
and the contact list (w-80). Port the tasks/calendar pattern: drag-to-
resize handles between panes, plus per-zone `Ctrl/Cmd +/-/0` zoom with
localStorage persistence. Each of the three zones (address-books /
contact-list / detail) should carry its **own independent** zoom
factor — including the contact list itself — and each should be a
labelled +/-/reset row in a contacts settings popover (mirroring the
matching tasks-pane request under the 2026-05-23 polish block).
**Resolution.** Three independent zoom factors per zone (books / list /
detail), persisted under `ete-sthetic.contacts.zoom.<zone>`, applied
via CSS `zoom` on each pane. `Ctrl/Cmd +/-/0` while the corresponding
zone is focused steps / resets that zone's factor (honored even from
text inputs, like the tasks module). Drag-to-resize handles sit on
the right edge of the books and contact-list panes — accent strip on
hover, solid while dragging, clamps `[140,360]px` for books and
`[220,600]px` for the list (defaults `208px` / `320px` to match the
former `w-52` / `w-80`); detail fills the remaining space. The handle
`stopPropagation`s its `onMouseDown` so it doesn't trip the zone's own
focus-zone click. New `ContactsSettingsPopover` (gear button in the
contact-list header) holds the three +/-/reset zoom rows — a narrow
component for now, designed to grow when adaptive-sync cadence lands.
Owns its own Esc / click-away dismissal mirroring the tasks
`SettingsPopover`.

### Zone meta-navigation + cross-zone fade — ✅ done
Ctrl+←/→ (or even bare ←/→ from the address-book list) should walk
between the three zones (address-books ↔ contacts ↔ detail), and the
out-of-focus zones should fade like they do in the tasks module. Today
the contacts view has no `focusZone` concept and all three panes stay
fully opaque regardless.
**Resolution.** Added `ContactsFocusZone = 'books' | 'list' | 'detail'`
to `ContactsView`. State persists under `ete-sthetic.contacts.focusZone`
so a module switch or remount lands where the user left off. The same
Ctrl-prefixed shortcuts the tasks module uses now work here:
`Ctrl+L`/`Ctrl+T`/`Ctrl+E` jump directly to a zone, `Ctrl+→` and
`Ctrl+←` step through them (clamping at the ends and yielding to native
word-jump inside text fields). The address-books arrow-nav was wired up
too — when `focusZone === 'books'`, `↑/↓` page through books via
`selectBook`; otherwise they walk the contact list as before. Each
zone applies an `opacity-{100|30|40}` class with a 300ms transition
(`opacity-30` for books/list, `opacity-40` for detail — same numbers as
MainView/DetailPanel). Each zone's outermost element catches
`onMouseDown` and sets the focus zone, so click-to-focus works without
hijacking inner controls. Bare `←/→` from the books pane was
intentionally skipped — `Ctrl+→` is the unambiguous path and adding a
bare-arrow stepper would have to fight with the future left-arrow
"collapse" semantics tracked under the tree-UX backlog.

## Polish & fixes (queued 2026-05-23)

### Make all keyboard shortcuts Ctrl-prefixed — ✅ done
Bare-letter shortcuts (`n` new, `f` filter, `s` sort, `m` move, `t` jump
to tasks, etc.) collide with the sidebar/task-list typeahead — typing a
letter is ambiguous between "shortcut" and "jump to the item whose name
starts with that letter." Standardise: every command shortcut becomes
`Ctrl/Cmd+<letter>`, freeing bare letters entirely for typeahead. The
existing typeahead in `MainView` (`taskTypeaheadRef`, `listTypeaheadRef`)
already works — just stop competing with it. Update `KeybindingsModal`
to reflect the new bindings.
**Resolution.** `MainView` now exposes `Ctrl+L` (focus lists), `Ctrl+T`
(focus tasks), `Ctrl+E` (open details) alongside the already-existing
`Ctrl+N` / `Ctrl+M` / `Ctrl+S` / `Ctrl+F`; the bare-letter handlers
(`l/t/e/m/s/n/f`) were removed. `CalendarView` converts `t` (today) and
`n` (new event) to their Ctrl counterparts (the digit 1–5 view switcher
stays — digits don't compete with typeahead). `ContactsView` converts
`n` (new contact) to `Ctrl+N`, kept `/` for search and Enter for opening
a contact; the contact list also moved its `typing` bail-out below the
Ctrl+N handler so the shortcut works even when the search box has
focus. Tooltips ("New list (n)", "Focus list selection (l)", "Filter
(f)", "New contact (n)") updated; the "Select a contact … press n" hint
on the empty contact pane was changed to `Ctrl+N`. `KeybindingsModal`
rewritten: every command row is now Ctrl-prefixed, a new "Tasks" group
calls out typeahead in both zones, and a navigation row documents
`Ctrl+E` / `Ctrl+→` / `Ctrl+Enter` / `Ctrl+←` zone-stepping. Unblocks
the `Ctrl+M` stay vs `Ctrl+Shift+M` follow split below.

### Move shortcut: `Ctrl+M` moves, `Ctrl+Shift+M` moves + follows — ✅ done
Today `m` opens the move-task picker; after picking a destination the
task is moved. Split that into two:
- **`Ctrl+M`** — move the task (and its subtree) to the picked list,
  but **stay in the current list** (no follow). The common case is "get
  this off my plate," not "go look at it where it landed."
- **`Ctrl+Shift+M`** — move **and** switch the active list to the
  destination so the user can keep working on the moved task there.

Implementation note: the existing `performMove` already returns the
created destination items; the follow-vs-stay distinction is just
whether `setActiveUid(destUid)` runs after the move resolves. Surface
both in `KeybindingsModal`.
**Resolution.** Added `follow: boolean` to `MovePayload` and gated the
post-success `setActiveUid(destUid) + setSelectedTaskUid(rootVtodoUid)`
on it. Stay mode clears `selectedTaskUid` rather than leaving the now-
gone uid dangling — arrow nav recovers cleanly from there. The
destination's in-memory items still get spliced in either way, so the
list is pre-warmed when the user does switch over manually. Keyboard:
the existing Ctrl+M handler reads `e.shiftKey` (already reaches with
shift held since the modifier bail-out runs later in the effect). Other
callers: the right-click "Move to another list…" defaults to stay (the
common case); drag-to-list keeps follow because the user's pointer
destination *is* the goal. `KeybindingsModal` now lists both as
separate rows.

### Help modal: scrollable, more visible, smoother — ✅ done
The `KeybindingsModal` is cramped (overflows without scrolling), blends
into the background, and has sharp corners. Three tweaks:
- Make the body **scrollable** (`overflow-y-auto` + a `max-h`), so long
  shortcut lists stay reachable as the catalogue grows.
- Bump visual prominence: a slightly translucent dark backdrop
  (`bg-black/60` or similar), a higher-contrast surface inside, maybe
  a small drop-shadow elevation.
- **Rounded corners** (`rounded-2xl` or `rounded-xl`) on the modal box
  to match the softer aesthetic the rest of the app is moving toward.
**Resolution.** Modal restructured as a flex-column: a fixed header
("Keyboard shortcuts" + ×), a scrolling body (`min-h-0 flex-1
overflow-y-auto`) capped at `max-h-[85vh]`, and the "Customizable
bindings…" footer pinned at the bottom. Visual lift: `rounded-2xl`,
`shadow-2xl`, a thin `ring-1 ring-border/60`, `max-w-lg`, and the
backdrop bumped to `bg-black/60 backdrop-blur-sm`.

### Independent zoom for the task-list pane — ✅ done (already shipped)
The task-list (middle) pane should carry its own persisted zoom level
that's **fully independent** of the sidebar and detail zooms, both for
`Ctrl+=`/`Ctrl+-`/`Ctrl+0` (when the task pane is the focused zone) and
as an explicit control in the settings popover. Per-zone zoom already
exists in `MainView` (`adjustZoom('tasks', …)` + CSS `zoom` on
`<main>`), but verify nothing's piggy-backing tasks zoom on another
zone's factor, and surface the current `tasks` zoom as a labelled
+/-/reset row in `SettingsPopover` alongside the existing readouts.
**Resolution.** Audited — both halves of the request were already
shipped:
- **Independence verified.** Each zone has its own `zoom.<zone>` state
  slice, its own `ete-sthetic.zoom.<zone>` localStorage key, and the
  Ctrl+/-/0 handler in `MainView` only touches `zoom[focusZone]`. The
  tasks zone applies its factor to `<main>` exclusively
  ([MainView.tsx:3595](src/components/MainView.tsx#L3595)); the
  sidebar and detail zones apply theirs to their own `<aside>`s. No
  shared factor anywhere.
- **Settings exposure already present.** `SettingsPopover` has a "Task
  card size" row with A−/A+ buttons + a clickable percentage (which
  resets on click), wired through `taskZoomPct` and `onZoom` to
  `adjustZoom('tasks', …)`. Renaming the label to "Task pane zoom" is
  arguably clearer but is a bikeshed; left as-is.
- **Follow-up done.** `SettingsPopover` now has a "Zoom" subsection
  with three labelled +/-/reset rows — Sidebar zoom, Task pane zoom,
  Detail zoom — wired through `onSidebarZoom` / `onZoom` /
  `onDetailZoom` to `adjustZoom(<zone>, …)`. The previous standalone
  "Task card size" row was retired; its function lives in the new
  three-row block.

### Alt+←/→ to indent / outdent a task — ✅ done
**Task.** Either Alt or Shift on the arrow keys should reparent a task
in the tree: Alt+→ indents (becomes a child of the previous sibling),
Alt+← outdents (becomes a sibling of the current parent). Alt+↑/↓
sibling reorder is intentionally deferred since it needs the per-list
manual-order store tracked elsewhere.
**Resolution.** Modifier scoped to **Alt only** (Shift stays free for
future selection-extension bindings). New `findParentAndSiblings`
helper in [`src/services/tree.ts`](src/services/tree.ts) returns
`{ parent, siblings, index }` for any uid in the tree (parent=null for
a root). The keybindings effect in
[`MainView.tsx`](src/components/MainView.tsx) handles Alt+← /
Alt+→ on the selected task: outdent computes the grandparent and
saves `{ parentUid: grandparent?.uid ?? null }`; indent reads the
previous visible sibling and saves `{ parentUid: prevSibling.uid }`.
Both reuse `handleSaveDetails`'s optimistic + rollback path. No-ops
gracefully (already root for outdent, first sibling for indent).
Scoped to the tasks zone and skipped inside text fields so it doesn't
fight native Alt+arrow word-jump.
**Implementation note.** `handleSaveDetails` is defined after the
keybindings effect, so a `handleSaveDetailsRef` forward-ref bridges
them (synced via an effect after `handleSaveDetails` lands). Avoids
both a TDZ ReferenceError and a re-subscription on every
`handleSaveDetails` identity change.

### Alt+↑/↓ to reparent across adjacent branches — ✅ done
**Task.** Under priority sort, Alt+↑/↓ on a subtask should move it to
the previous/next *parent* in the tree, changing only the hierarchy
(not the priority that drives sort order). Sibling reorder remains
deferred behind the manual-order store.
**Resolution.** Added a third arm to the existing Alt+arrow block in
[`MainView.tsx`](src/components/MainView.tsx). For the selected task
it looks up its parent's location via `findParentAndSiblings`, then
re-points `parentUid` at `parentLoc.siblings[parentLoc.index ± 1]`
— last child of the previous branch on Alt+↑, first child of the
next branch on Alt+↓. No-ops for a root (no parent to step) and at
the ends of the parent's sibling row. Position within the destination
is decided by the active sort comparator, so under priority sort the
moved row slots in by its existing priority — the hierarchy changes,
the sort key doesn't. UX caveat shared with Alt+→: if the destination
parent is collapsed in TaskTree, the moved row disappears until the
user expands it.

### Ctrl+Shift+S to force sync every list — ✅ done
**Task.** A keyboard equivalent of the sidebar "sync all lists"
button: force a sync of every list now, bypassing the per-list
staleness/freshness windows.
**Resolution.** `Ctrl+Shift+S` calls `syncAll()` directly. The
existing `Ctrl+S` handler (sort popover) now gates on `!e.shiftKey`
so the Shift variant doesn't fall through. The same spinners as the
toolbar sync-all button light up (per-row + aggregate count).

## Backlog (queued 2026-05-23 — batch 2)

### Ctrl+←/→ should not exit an in-progress task name — ✅ done
**Task.** After `Ctrl+N` opens the inline new-task input, pressing
`Ctrl+←` or `Ctrl+→` while typing the name jumps the focus zone
(meta-nav) instead of staying inside the input. The user should
have to commit (`Enter`) or cancel (`Esc`) the create first; zone
meta-nav should only fire once writing is done.
**Resolution.** Root cause wasn't the global `inTextField` check —
that was already correctly catching `HTMLInputElement` and bailing
out. The culprit was `InlineCreate`'s own keydown handler in
[`TaskTree.tsx`](src/components/TaskTree.tsx):
- The Ctrl+→ commit-and-follow branch fell through to `onCancel()`
  when the input was empty, destroying the draft.
- The bare ArrowLeft branch had no modifier guard, so
  Ctrl+ArrowLeft on an empty input also triggered `onCancel()`.
Both made the input vanish + selection shift, which read as a zone
jump from the user's seat. Fix: Ctrl+→ no-ops on an empty input
(lets native word-jump handle it instead of cancelling), and the
ArrowLeft cancel branch now gates on `!e.ctrlKey && !e.metaKey` so
Ctrl/Cmd-ArrowLeft is always native word-jump regardless of input
contents. QuickAdd was already correct (no cancel on empty Ctrl+→,
no ArrowLeft branch at all).

### Open `.ics` files in ete-sthetic → one-click add to calendar — ✅ done (needs cargo rebuild + reinstall)
**Task.** Register ete-sthetic as a handler for `.ics` /
`text/calendar` files so a double-click anywhere (file manager,
browser download, "Open with" from a mail client) opens the app
with an "Add to calendar" prompt instead of dropping the file in
some other calendar app or doing nothing.
**Resolution.** Built on top of the quick-add-VEVENT picker so the
single source of truth for "an .ics arrived from anywhere" stays
`ImportIcsModal`. Wiring:
- **Tauri bundle config.** `tauri.conf.json` `bundle.fileAssociations`
  registers `ics` / `ifb` with `mimeType: text/calendar` and
  `role: Viewer`. Tauri's bundler emits the matching `.desktop`
  entry on Linux and `CFBundleDocumentTypes` on macOS at install
  time; Windows installers gain the registry entries the same way.
  Only takes effect after a fresh `cargo build` / `tauri build`
  and reinstall — dev mode (`cargo run`) doesn't register OS-level
  associations.
- **Rust argv capture.** `src-tauri/src/lib.rs` parses
  `std::env::args()` on startup, stashes any path ending in
  `.ics` in a `Mutex<Option<String>>` exposed via Tauri's `manage`.
  New `take_pending_ics` command drains the slot exactly once.
- **JS handoff.** `App.tsx` calls `invoke('take_pending_ics')`
  after authentication. If a path comes back: force-enables the
  calendar module if disabled (the user explicitly opened a
  calendar file), switches the active module to calendar, then
  dispatches `ICS_OPEN_EVENT` with the path. `CalendarView`
  listens, reads the file via `readTextFile`, parses with
  `parseIcsCandidates`, and opens the picker (which already
  handles 1-event vs N-event labels and UID-based "Updates
  existing" badges). On dev mode against a binary without the
  command, the invoke catches and silently no-ops so drag-drop
  and Paste invite keep working.
- **Subsequent-launch handoff.** ✅ done. `tauri-plugin-single-instance`
  is now the first plugin registered. A second double-click while the
  app is running no longer spawns a window — the OS routes the new
  argv into the running instance's callback, which pulls the `.ics`
  path out (`ics_arg_in`), stashes it in the same `PendingIcs` slot,
  emits an `ics-open` Tauri event, and refocuses (`unminimize` +
  `set_focus`) the main window. `App.tsx` listens for `ics-open` via
  `@tauri-apps/api/event` and routes it through the same
  `routeIcsPath` helper the cold-start `take_pending_ics` drain uses
  (force-enable calendar → switch module → dispatch `ICS_OPEN_EVENT`).
  Linux / Windows forward argv this way; a macOS file-open while
  running arrives via `RunEvent::Opened` instead — ✅ now handled too.
  Needs `cargo build` + reinstall to take effect
  (`cargo check` passes; pulls `tauri-plugin-single-instance v2.4.2`).
- **macOS RunEvent::Opened handoff.** ✅ done (needs `cargo build` +
  reinstall; only exercisable on macOS). The builder tail moved from
  `.run(generate_context!())` to `.build(…)?.run(|app, event| …)`, and a
  `#[cfg(any(target_os = "macos", target_os = "ios"))]` arm drains any
  `file://…​.ics` URL out of `RunEvent::Opened { urls }`. Both the
  single-instance argv callback and this arm now funnel through a shared
  `stash_and_emit_ics` helper, so the frontend path (`PendingIcs` slot +
  `ics-open` event) is identical on every platform. Closure params stay
  underscored so the no-op build on Linux / Windows compiles cleanly.
- **Filesystem scope.** The existing fs allowlist covers `$HOME`,
  `$DOCUMENT`, `$DESKTOP`, `$DOWNLOAD` — enough for the common
  cases (mail downloads, attachments). Reads from `/tmp` or
  other locations error in the picker's notice toast; expand
  `capabilities/default.json` if it bites in practice.

### Quick-add VEVENTs from mail invites (without the full Mail module) — ✅ DnD + paste + OS open-with all done
**Task.** Even before the proposed Mail module lands, give users
a fast path to drop an invite into the calendar from whatever
mail client they're already using. Mail invites are by far the
most common source of VEVENTs and worth a shortcut today.
**Resolution.** Two of the three surfaces shipped, both feeding a
shared `services/icsImport.ts` helper (`parseIcsCandidates` +
`isIcsFile`) so the future Mail-module Accept-invite flow can reuse
the same parse/de-dup/picker path 1:1.
- **Drag-and-drop target.** `CalendarView`'s outer flex container
  takes `onDragOver` / `onDragLeave` / `onDrop`. While a drag is
  hovering, a full-pane "Drop .ics to import" overlay appears
  (`icsDragHover` state). On drop the first .ics file is read via
  `File.text()`, parsed by `parseIcsCandidates`, and the candidates
  are passed to the picker modal. Empty / unparseable files surface
  a notice toast rather than silently failing.
- **Paste-to-import.** A new "Paste invite" button next to "+ New"
  opens `PasteIcsModal` — a focused textarea that live-parses on
  every keystroke and shows a "N events ready to import" hint
  underneath. The Continue button hands the candidates to the
  picker (same path drag-drop uses).
- **Picker (`ImportIcsModal`).** Lists every candidate with its
  summary + parsed start, walks `eventsByCal` for UID matches and
  badges those rows "Updates existing" (iTIP UPDATE), exposes a
  calendar dropdown (defaults to the first non-hidden, non-deleted
  calendar), and a "N new · M updated" tally. `onConfirm` calls
  `replaceEventRaw` for existing UIDs and `createEventRaw` for
  fresh ones, then resyncs the target calendar so the new rows
  paint without waiting for the next adaptive tick.
**Resolution (OS open-with).** Landed under the "Open `.ics` files"
entry — the app registers as a `text/calendar` handler at the Tauri /
OS layer, parses the path out of argv on cold start, and (now) also
handles warm second-launches via `tauri-plugin-single-instance`. Both
arrival paths reuse this same `parseIcsCandidates` + picker flow, so
the three surfaces (drag-drop, paste, OS open-with) are fully unified.

### Custom Etebase server URL — ✅ done
**Task.** Let users point ete-sthetic at their own Etebase server
instead of the hard-coded default (self-hosted Etebase forks /
non-etebase.com deployments).
**Resolution.** Most of the plumbing already existed — `LoginScreen`
had a "+ Custom server" disclosure and `etebase.ts` exported
`DEFAULT_SERVER` + accepted a `server` argument to `login()`. Two
things were missing:
- The chosen URL was only persisted inside the session blob
  (`store.ts`'s Tauri Store), which is wiped on logout. So a
  self-hoster signing in to their box, signing out, and signing
  back in saw the URL reset to the hard-coded default.
- Saved URL wasn't read back into the LoginScreen on mount.
Fixed by adding a separate `ete-sthetic.etebase.serverUrl` key in
`localStorage` (lives outside the session Tauri Store so it
*outlives* logout). `LoginScreen` reads it via `readSavedServer()`
on first render and seeds both the `server` state AND
`showAdvanced` (auto-expands the disclosure when a non-default
URL is saved, so the user sees which host they're about to
authenticate against). On successful login, `writeSavedServer()`
persists the chosen URL — or removes the key when the user reverts
to the default, so localStorage doesn't accumulate cruft. Validate-
before-submit was left to the existing trim + `Account.login`
error path; the inline error banner already surfaces server-side
failures.

### Disable individual modules — ✅ done
**Task.** Some users only want a subset (tasks only, or
tasks + contacts but no calendar, etc.). Let each module be turned
off so its switcher button hides and its background sync stops
running.
**Resolution.** New `services/moduleFlags.ts` exposes
`readModuleEnabled(m)` / `setModuleEnabled(m, on)` keyed on
`ete-sthetic.modules.<m>.enabled` in localStorage (default ON — only
explicit `'false'` disables). Flips broadcast a custom
`MODULE_FLAGS_CHANGED_EVENT` so multiple settings popovers stay in
sync without prop-drilling — same pattern the hints toggle uses.
Tasks is *locked on* (defensive no-op in the service + a `locked`
flag in the UI) so the user can't strand themselves with no home
module. New `components/ModuleToggles.tsx` renders the "Modules"
subsection (three toggle rows + a one-liner hint) and is embedded
in all three settings popovers between Help and Account. `App.tsx`
holds an `enabledModules: Set<ModuleName>` mirrored from the flags
via the same event; the bottom-left `ModuleSwitch` filters its
buttons through the set, and an effect re-pins `module` to `tasks`
if the active one gets disabled mid-session. The lazy Suspense
gates for calendar/contacts double-check `enabledModules.has(m)`
so a disabled view never mounts → its sync timers don't run → no
extra gating needed inside the views themselves. Snapshots and
in-memory caches are untouched, so re-enabling a module brings it
back instantly.

### Move logout to the settings menu — ✅ done
**Task.** Logout currently sits at a high-visibility surface
(bottom-left of the sidebar). Move it into the settings popover so
the persistent sidebar real estate goes to navigation only.
**Resolution.** `onLoggedOut` is now passed through `App.tsx` to all
three module views (`MainView` / `CalendarView` / `ContactsView`);
each owns its own `handleLogout` that calls `etebase.logout()` then
`onLoggedOut()`. All three settings popovers
(`SettingsPopover` / `ContactsSettingsPopover` /
`CalendarSettingsPopover`) gained an `onLogout` prop and render an
"Account" subsection (separator + uppercase header) with a full-width
"Sign out" button at the bottom — so logout is reachable from any
module's settings. The sidebar logout button + its containing footer
div in `MainView` are gone, freeing that real estate.

### Module: Mail (proposed) — ➜ moved to Long-term
Out of the active backlog. Multi-week scope; the existing
quick-add-VEVENTs flow (drag-drop + paste) already covers the
80 % use case (one-click invite into the calendar). The full plan
is preserved verbatim under [Long-term](#long-term) at the bottom
of this file.

## Backlog (queued 2026-05-24)

### Moved/indented task: highlight follows to the parent when the row is hidden — ✅ done
**Task.** When a task is reparented (Alt+→ indent, Alt+↑/↓ cross-branch
reparent, drag/move-pick into a collapsed branch) and the moved row
ends up hidden — destination parent is collapsed, or the moved item
is now a child under a collapsed ancestor — the selection silently
drops because `selectedTaskUid` points at an invisible row. Instead,
the highlight should walk up to the nearest *visible* ancestor (the
new parent, or its visible ancestor) so the user still has a clear
"this is where it went" anchor and arrow-nav has a sensible home.
**Resolution.** Added a `useEffect` in
[`TaskTree.tsx`](src/components/TaskTree.tsx) that watches
`[selected, visible, roots]`. When `selected` is set but isn't in
`visible` (the flatten-with-expand output), it walks up the `roots`
tree via `findParentAndSiblings` and selects the nearest ancestor
that IS in `visible`. Cycle-safe (64-step cap; `buildTree` already
breaks cycles but the guard is cheap insurance). Lives inside
TaskTree because the expand state (the actual "what's hidden")
isn't accessible to MainView. If the selected uid isn't anywhere
in `roots` (filtered out entirely, or genuinely deleted), the
effect bails — that case is already handled by `focusTasks` when
the user re-enters the zone (falls back to first visible task).
Covers all reparent flows (Alt+→ indent, Alt+↑/↓, drag-to-list,
move-pick) at once, without each call site having to know.

### Shift+Tab in the confirm modal escapes instead of cycling — ✅ done
**Task.** `ConfirmModal` traps `Tab` between Cancel and Confirm, but
`Shift+Tab` exits the modal entirely (focus lands somewhere behind
it). It should mirror `Tab` — cycle backward between the two buttons.
Also covered: `←/→` already cycle, so this is purely the reverse-Tab
case in the keydown handler.
**Resolution.** The toggle logic already covered both directions
(`e.key === 'Tab'` matches Shift+Tab too, and with two buttons "toggle
= cycle"), but the listener was registered in the bubble phase so
the browser's native Tab focus-move (the keydown's default action)
could win on platforms where focus advances mid-dispatch. Switched
the `window.addEventListener('keydown', …)` to capture phase
(`{ capture: true }`) so `preventDefault` runs before any other
handler in the chain and focus stays trapped between Cancel/Confirm
in both directions.

### Global "Synced Xs ago" status in the top-right — ✅ done
**Task.** The design mock shows a small "● Synced 14s ago" line in the
top-right of the window — a single at-a-glance indicator that the
whole app is up to date. We already track per-list sync timestamps
(`lastSuccessfulSyncAt` in taskstore / `lastSyncedAt` in
ContactMemory) and per-list spinners; this would be the global rollup.
**Resolution (MVP).** New `services/syncStatus.ts` exposes
`getSyncStatus()` which reads the *oldest* `lastSyncedAt` across all
collections in every enabled module (returns null when no data —
fresh login / pre-first-sync). `formatSyncAge(ts, now)` buckets it as
"Just synced" / "Synced Ns ago" / "Synced Nm ago" / "Synced Nh ago"
/ "Synced <date>". New `components/SyncStatusPill.tsx` is a fixed
top-right pill with an accent dot + the label; hover shows the
absolute timestamp; self-ticks on a 30 s cadence and also refreshes
on window focus (so a laptop coming out of sleep doesn't show a
stale label). Listens to `MODULE_FLAGS_CHANGED_EVENT` so disabling
a module drops its timestamps from the rollup immediately. Mounted
at the App level in `App.tsx` next to the `ModuleSwitch`, so the
same widget appears regardless of which module is active. To
support the calendar in the rollup, `CalMemory` gained a
`lastSyncedAt: Map<string, number>` (was previously only persisted
to disk in the cal snapshot); `CalendarView` seeds it from the disk
snapshot on cold load and updates it on every successful sync.
**Resolution (follow-up).** All three deferred items shipped in the
next pass. `syncStatus.ts` gained an in-flight Set, an errors Set,
and a `Map<ModuleName, () => Promise<void>>` of sync-all handlers,
all subscribed to via `subscribeSyncStatus(fn)`. Each module's view
mounts two `useEffect`s — one mirroring its local "anything in
flight" Set into `setModuleSyncing(m, …)`, and one calling
`registerSyncAllHandler(m, syncAll)` (cleanup handles unmount).
Contacts additionally pushes its `errorByBook` size through
`setModuleSyncFailed('contacts', …)`. The pill now:
- Renders "Syncing…" with a pulsing dot while anything is in flight.
- Renders "N failed" in the danger colour when any module has a
  failure on the books (tooltip lists the failing modules + hints
  "click to retry").
- Is clickable: invokes `triggerSyncAll()` which fans out to every
  registered handler whose module is enabled. Disabled / unmounted
  modules silently no-op.
- Falls back to the original "Synced … ago" label when idle.
Logout calls `resetSyncStatus()` so a re-login starts fresh. Tasks
& calendar sync-all is "iterate collections, call per-collection
sync"; contacts is the same; all three reuse existing per-row code,
no new sync paths.

### Remember per-list cursor position when switching lists — ✅ done
**Task.** Today, switching away from a list and back resets the
selection (typically to the first task). Persist the
`selectedTaskUid` per collection so returning to e.g. "Dailies"
lands on the row the user was last on. Forget the entry if that uid
no longer exists in the list (deleted / moved away) — fall back to
the first task in that case. Probably a `Map<collectionUid, uid>`
in `MainView` state, persisted to localStorage under
`ete-sthetic.tasks.lastSelected`.
**Resolution.** Added `lastSelectedByCollection: Map<string, string>`
to `TaskMemory` (`taskstore.ts`), persisted to localStorage under
`ete-sthetic.tasks.lastSelected` (JSON-serialised
`Object.fromEntries`). New `rememberLastSelected(colUid, taskUid)`
helper flushes the in-memory map + storage on each save; `null`
forgets the entry. `MainView` adds two effects gated on a
`prevActiveUidRef`: on `activeUid` change, restore the saved
selection from the map; on `selectedTaskUid` change while
`activeUid` is stable, persist the current selection. The save
effect skips null selections so a deleted-task-then-list-switch
doesn't wipe out the saved position. Stale uids (task deleted in
another session) fall through to the existing `focusTasks` validation
which already falls back to the first visible task. `resetTaskMemory`
clears both the in-memory map and the localStorage key on logout.

## Contacts polish (queued 2026-05-24)

### BDAY rendered as raw `YYYYMMDD` — ✅ done
**Task.** The contact card shows `BIRTHDAY 19991022` — the raw vCard
`BDAY` value (`YYYYMMDD`, no separators) is being printed as-is.
Format it the same way other dates are shown elsewhere in the app
(e.g. `1999-10-22` or `22 Oct 1999`). Likely a `formatVcardDate`
helper in `services/vcard.ts` or inline in `ContactsView.tsx` where
BDAY is rendered. Be tolerant of vCard 3.0 `YYYY-MM-DD` *and*
vCard 4.0 `YYYYMMDD` / partial dates (`--MM-DD` for "month + day,
no year") — the parser already preserves the raw value, the display
just needs to normalise it.

### Ctrl+F focuses the contacts search bar — ✅ done
**Task.** The tasks module's `Ctrl+F` focuses the filter input; the
contacts module should mirror this and focus the contact-list search
bar. Today `Ctrl+F` either does nothing or hits the browser find
dialog. Add a keydown handler in `ContactsView` that calls
`preventDefault` + focuses the search input ref (the `/` shortcut
already does this — Ctrl+F just needs to share the path).
**Resolution.** New handler in `ContactsView`'s keydown effect that
catches `(Ctrl|Cmd)+F`, calls `preventDefault`, focuses the
`searchRef`, and selects its current text (so the user can replace
the filter in one keystroke). Honored even from inside text fields
so jumping back to the search bar from the editor works.

### Detail / contact-list fade too aggressive when not focused — ✅ done
**Task.** Today the inactive-zone fade in contacts is `opacity-30`
(books / list) and `opacity-40` (detail) — the same numbers the
tasks module uses. The contacts panes contain dense text (emails,
phones, addresses) where 30 % is too washed-out to read while
keyboard-driving from another zone. Bump the inactive opacities
up a notch — try `opacity-60` for the list and `opacity-70` for
the detail card, keeping books at 30 since it's a low-information
strip. Apply the same easing already on the class.
**Resolution.** Contact list `opacity-30 → opacity-60`; detail
`opacity-40 → opacity-70`; books left at `opacity-30` per the plan
(it's a thin strip of book names, not dense content).

### Bigger resize-handle hit area — ✅ done
**Task.** The drag-to-resize edges between contact panes (and the
sidebar in tasks) are `w-1.5` (6 px) wide, which is fiddly to grab
with a mouse. Bump the hit area to `w-2.5` or `w-3` (10–12 px) so
it's easier to find, while keeping the *visible* line a single
1 px stroke (the inner `<div className="w-px ...">` stays). Apply
to all four handles: tasks-sidebar, contacts-books, contacts-list,
and the detail panel's left edge.
**Resolution.** `w-1.5 → w-2.5` (6 → 10 px) across all five sites:
tasks sidebar (`MainView.tsx`), tasks detail (`DetailPanel.tsx`),
contacts books + contacts list (`ContactsView.tsx`), and the
calendar sidebar (`CalendarSidebar.tsx`) — caught the calendar one
too since it shares the pattern. Inner `w-px` stroke unchanged.

## Backlog (queued 2026-05-24 — batch 2)

### Configurable inactive-zone fade levels (per zone) — ✅ done
**Task.** Today every module hard-codes its inactive-zone opacities
(tasks: sidebar 30 / detail varies · contacts: books 30 / list 60 /
detail 70 after the recent bump). The user wants a setting to dial
each of the three zones' fade independently — e.g. some prefer
strongly de-emphasised inactive zones, others want them barely
faded so they can scan both panes at once.
**Resolution.** Simplified to three *global* prefs (sidebar /
middle / detail) applied uniformly to Tasks and Contacts — the
two modules with focus-zone systems. The original plan called for
per-module + a "sync across modules" toggle; the simpler model
covers the same use case with a fraction of the surface area and
can be split per-module later if the user actually wants it.
- New `services/inactiveOpacity.ts` keys `ete-sthetic.inactiveOpacity
  .<sidebar|middle|detail>` in localStorage. Range 20–100 % in 10 %
  steps. Defaults match the previous hard-codes (30 / 60 / 70).
- New `hooks/useInactiveOpacities()` returns the three values as
  0–1 floats and re-renders on the broadcast event.
- `MainView` (tasks aside + main pane) and `ContactsView` (books,
  list, detail) replaced their `opacity-N` class strings with an
  inline `style={{ opacity: active ? 1 : inactiveOpacities.<zone> }}`.
  `DetailPanel` honours the `detail` pref in the pinned-but-not-
  focused case (collapsed-strip opacity is a separate visual
  treatment and intentionally not user-tunable).
- New `components/InactiveOpacitySettings.tsx` renders the three
  +/-/reset rows. Embedded in both `SettingsPopover` and
  `ContactsSettingsPopover` between Help and Modules; flipping a
  slider in either popover is mirrored everywhere via the
  `INACTIVE_OPACITY_CHANGED_EVENT`. CalendarView doesn't yet have a
  focus-zone system, so the prefs no-op there — a follow-up if the
  calendar module grows one.

### Completed / total subtask counter on parent rows — ✅ done
**Task.** Each parent task should optionally show a small "3/8" (or
similar) counter — completed subtasks vs total subtasks — so the
user can see progress at a glance without expanding the branch.
Both halves of the display should be independently toggleable:
"show completed sub-tasks" + "show total sub-tasks."
**Resolution.** New `services/taskRowSettings.ts` keys two booleans
under `ete-sthetic.tasks.row.show{Completed,Total}Count` (default
both ON) and broadcasts `TASK_ROW_SETTINGS_CHANGED_EVENT` on flip.
`TaskTree` reads both, plus a `subtaskCounts: Map<uid, {done, total}>`
memoised on `roots` (single recursive walk; entries only added for
nodes with children, so the lookup itself doubles as the leaf
skip). Inside the row render, a small `<span>` between the title
and the priority/due pills renders "3/8", "3", "/8", or nothing
depending on the toggle combination. Style is a faint
`tabular-nums` pill in `bg-surface-2`. Toggles surface in
`SettingsPopover` under a new "Task row" subsection (between Help
and Inactive-zone fade); the popover and TaskTree both subscribe
to the broadcast event so flipping a toggle takes effect without
a remount.

## Backlog (queued 2026-05-24 — batch 3)

Test-pass after the "do the three easy/medium" round surfaced this
batch. Some items are calendar polish that hasn't had a polish pass
yet; others are contacts feature gaps; one is a UI nit on the
resize-handle work.

### Resize-handle hit area pinched the sidebar counts column — ✅ done
**Task.** Bumping the resize-handle hit area from `w-1.5` (6 px) →
`w-2.5` (10 px) was a usability win for grabbing the edge, but the
sidebar list rows render a counts indicator (`…` while loading,
then the open-count) flush with the row's right edge — and the
new wider handle visually overlapped the last 2 px of that column.
User prefers a slightly smaller handle to a layout change.
**Resolution.** Handles shrunk to `w-2` (8 px) across the four
sites (`MainView` sidebar, `DetailPanel` left edge, contacts books
& list, `CalendarSidebar`). Still meaningfully bigger than the
original 6 px, but the counts column gets its 2 px of breathing
room back.

### Move the global Sync pill out of the top-right — ✅ done (relocated into a dedicated top bar)
**Task.** The top-right is busy real estate — window controls live
there and the new `SyncStatusPill` competes with them visually. The
user suggests relocating to the centre-top of the active module's
header, next to the title and the open/total count. The calendar
header is busy in the top-right too (view buttons, sync badge);
the same centre-top placement would fit there.
**Resolution (interim).** Shipped the smaller change: pill now
renders at `fixed top-3 left-1/2 -translate-x-1/2` instead of
`right-3 top-3`, so it sits centred along the top edge clear of
the window controls and each module's busy top-right cluster.
This keeps the wiring as-is (App-level mount, no per-module
embed) but removes the visual competition the user flagged.
**Resolution (final).** Superseded the interim centre-top float: the
pill now renders inline in a dedicated app-level top bar that it
shares with the module switcher (`App.tsx` header — `ModuleSwitch` on
the left, `SyncStatusPill` on the right, `justify-between`). This
removes the visual competition with the window controls AND the
per-module top-right clusters without touching any module header, so
the per-module embed is moot — a single shared bar is both cleaner and
less invasive than threading the pill through three headers. The
deferred per-header embed is dropped as no-longer-needed.

### Calendar: sort the calendars sidebar — ✅ already implemented
**Task.** The sidebar lists calendars in server order today. Add a
sort mechanism mirroring the tasks sidebar (sort + reverse), but
keep the options minimal — name + reverse only is enough, since
calendars don't have counts to sort by.
**Resolution.** Audit: this already exists. `CalendarView` has
`calSort` (`'original' | 'name'`) and `calSortReverse` state, both
persisted under `cal.sortBy` / `cal.sortReverse`. The
`CalendarSettingsPopover` has a "Sort calendars" block with an
"Order" dropdown ("As listed" / "Name (A–Z)") and a "Reverse"
toggle. Discoverability gap, not a missing feature — the user
just hadn't opened the calendar settings gear.

### Calendar: subscribe to external / ICS-stream calendars — ✅ done (needs `npm install` + `cargo build` to enable)
**Task.** Public calendars (public holidays, sports schedules,
sprint cadences) are usually published as a remote ICS URL the
user wants to subscribe to read-only. Tasks today only knows
about etebase-backed calendars.
**Resolution.**
- **HTTP path.** Added `@tauri-apps/plugin-http` (JS) +
  `tauri-plugin-http = "2"` (Cargo) + `http:default` /
  `http:allow-fetch` with `{http,https,webcal}://**` scope in
  `capabilities/default.json`, registered the plugin in
  `lib.rs`. Fetch runs through Rust → no browser CORS, which
  was the blocker the original entry called out. Until you
  `npm install && cargo build` (or `tauri build`) and reinstall,
  the JS will throw at fetch time; the row surfaces the error
  via its ⚠ badge.
- **Storage.** `services/icsSubscriptions.ts` —
  `IcsSubscription = { id, url, name, color, refreshMinutes,
  lastSyncedAt, lastError }`; persisted to localStorage under
  `ete-sthetic.cal.subscriptions` as a JSON array. Subscriptions
  are a per-machine preference (the URL is universal but each
  device decides to subscribe), so no etebase round-trip.
  Fetched events live in `calstore.eventsBySub` — in-memory
  only, since a re-fetch is cheap and on-disk would be redundant
  with the source URL.
- **Fetch + parse.** `fetchIcsSubscription(url)` normalises
  `webcal://` → `https://`, fetches with the plugin, runs the
  body through the existing `splitIcs` + `parseVEvent` path the
  quick-add VEVENTs flow already uses. Per-event itemUid comes
  from the VEVENT's UID line (so re-fetches dedupe naturally)
  and falls back to the index when absent.
- **Render.** `CalendarView.visibleEvents` reducer was extended
  to walk both `eventsByCal` (etebase) and `eventsBySub` so
  every grid (`MonthGrid` / `TimeGrid` / `YearGrid` /
  `DayPopover`) renders subscription events alongside owned
  ones without per-grid changes. Per-subscription colour seeds
  `colorByItem`; `calByItem` carries the subscription id so the
  popover can label the source.
- **Read-only.** `EventPopover` gained a `readOnly` prop that
  hides Edit / Delete and shows "Read-only — synced from a
  subscription." in their place. `openEvent` checks whether the
  resolved id is a subscription and sets the flag — no path can
  reach the composer for a sub event.
- **Sidebar.** `CalendarSidebar` got a new "Subscriptions"
  section under the etebase calendar list with a `+` button
  that opens an inline URL input (Enter commits, Esc/empty-blur
  cancels — same UX shape as `+ New calendar`). The auto-name
  is derived from the URL's basename via
  `suggestSubscriptionName`. Each row: colour-swatch checkbox
  (toggles `hiddenSubs`), name (double-click to rename, hover-
  visible ✎ button), spinner while syncing, ⚠ button with the
  last error tooltip + retry-on-click, hover-cluster with sync
  / rename / remove. The ⚠ stays until the next successful
  fetch clears it.
- **Periodic refresh.** A 60s `setInterval` in CalendarView ticks
  every subscription; rows whose age in minutes ≥ `refreshMinutes`
  re-fetch. `refreshMinutes <= 0` means "manual only" (refresh
  via the per-row sync button). Initial fire on mount catches
  cold rows immediately. Default cadence is 60 min — exposed in
  `REFRESH_OPTIONS` for a future per-subscription cadence
  picker.
**Follow-up (this batch).** Per-subscription editor landed. Each
subscription row in `CalendarSidebar` got a ⚙ button in its hover
cluster that toggles an inline `<SubEditor>` panel directly below
the row (one row at a time so the sidebar doesn't shift around).
The editor has two blocks: a **Colour** swatch row (curated 7-colour
palette + accent-default "✕" + custom hex via colour input or text
field with Enter to commit), and a **Refresh every** select wired
through the existing `REFRESH_OPTIONS` grid
(Manual/15min/30min/1h/4h/12h/24h). All edits flow through a new
`onUpdateSubscription(id, patch)` prop that re-uses
CalendarView's existing `updateSubscription` for the localStorage
write + state mirror — so a colour change recolours the events
immediately (via `colorByItem`) and a refresh-cadence change is
picked up by the next periodic tick of the 60s interval.
**Deferred (follow-ups).**
- **ETag / `Last-Modified` conditional GET ✅ done (this batch).**
  `IcsSubscription` gained optional `etag` + `lastModified`
  fields, populated from every successful response's headers and
  echoed back as `If-None-Match` / `If-Modified-Since` on the next
  fetch. `fetchIcsSubscription` now returns a discriminated
  `FetchResult` — `{ kind: 'fresh', events, raw, etag,
  lastModified }` on a 200 or `{ kind: 'not-modified', etag,
  lastModified }` when the server responds 304. CalendarView's
  fetch path branches on the union: a `not-modified` result keeps
  the in-memory events untouched, just bumps `lastSyncedAt` and
  refreshes the validators (some servers re-mint the ETag on
  304). The first-ever fetch in `handleAddSubscription` has no
  validators to send and always lands in the 'fresh' branch.
  Old persisted subscriptions without these fields decode with
  null validators — the first refresh after upgrade is
  unconditional, then the cycle kicks in.
- **Per-subscription disk snapshot ✅ done (this batch).** New
  `services/icsSubscriptionSnapshot.ts` mirrors
  `calsnapshot.ts` — `saveSubSnapshot` / `loadSubSnapshot` /
  `clearSubSnapshot` / `clearAllSubSnapshots`, keyed
  `subevents.<id>` in the same Tauri Store. `CalendarView`'s
  mount effect cold-loads all subscription snapshots (gated on
  the warm `CalMemory` cache being empty) and seeds
  `eventsBySub` only for entries the in-memory state hasn't
  already populated — so a network fetch that lands first wins
  over an older snapshot. `fetchSubscription` (and the inline
  fetch in `handleAddSubscription`) save the snapshot on every
  successful fetch; `handleRemoveSubscription` wipes that
  subscription's snapshot so re-adding the same URL with a new
  id doesn't briefly paint old events. `clearAllSubSnapshots`
  joins `clearAllCalSnapshots` / `clearAllContactSnapshots` in
  `etebase.ts::logout` so signing out leaves nothing behind.

### Calendar: create new calendars from the app — ✅ done
**Task.** Tasks has "+ New list"; calendar doesn't. Adding a new
local calendar today requires another EteSync client (Etesync web,
phone app, …).
**Resolution.** New `createCalendar(name, opts)` wrapper in
`services/etebase.ts` (delegates to the existing
`createCollection` with `CALENDAR_COLLECTION_TYPE` — symmetric
with `createAddressBook`). `CalendarSidebar` gained a "+" button
next to the "Calendars" header label that opens an inline name
input (focuses on mount, Enter commits, Esc / empty-blur cancels).
On commit, `CalendarView.handleCreateCalendar` calls the helper
then refreshes the list via `listCalendars()` — no optimistic
placeholder for now to match the calendar module's existing
simpler model (tasks does the optimistic dance, calendar doesn't
have the same scaffolding yet). Failures surface in the existing
notice toast. Colour picker is a follow-up; the new row uses the
etebase default until the user opens the calendar in another
client to pick one.

### Calendar: find/toggle hidden calendars — ✅ done
**Task.** Hiding a calendar today is via the checkbox in the
sidebar — but if the user has many calendars, finding one to
toggle is tedious. Want a quick "show all / hide all / search by
name" affordance.
**Resolution.** `CalendarSidebar` gained a small control block
below the "Calendars" header (only rendered when there's at
least one calendar): a typeahead filter input (substring,
case-insensitive) and a "Show all" / "Hide all" pair of text
buttons. The filter narrows the rendered list as the user types;
the buttons clear or fully populate the `hidden` set via two new
handlers on `CalendarView` (`showAllCalendars` /
`hideAllCalendars`). Per-row checkbox semantics are unchanged.

### Calendar: sidebar calendar names truncate too aggressively — ✅ done
**Task.** The left-panel calendar row labels are heavily truncated
(see screenshot: "Opencl…", "Inves…", "0_IMP…", "Birthd…",
"Scho…", ".c_UiT_…"). They should span to the full right edge of
the sidebar before clipping.
**Root cause.** The name span DID have `truncate min-w-0 flex-1`,
so it tried to take whatever space was left. The culprit was the
hover-action cluster: five inline buttons (sync, rename, default
star, import, export) each `shrink-0` and `opacity-0` — they
reserved ~120 px of layout space *even when invisible*, leaving
the name with very little. The name truncated to fit the leftover.
**Resolution.** Re-grouped the row into:
- The colour checkbox + name (always visible, fills as before).
- A status block beside the name: spinner *when syncing*, ★ *when
  default* — these are status, not actions, so they're always
  shown when set and take no space otherwise.
- A `<div className="hidden group-hover:flex group-focus-within:flex">`
  hover-action cluster holding the four toggle-able buttons (sync,
  rename, set-default-toggle, import, export). Hidden entirely
  (no reserved width) until the row is hovered or one of its
  buttons gets keyboard focus. The name now fills almost the full
  sidebar width when the user isn't pointing at the row.

### Calendar event composer: Ctrl/Shift modifiers on time / date arrows — ✅ time + day + month/year all done
**Task.** When editing the start/end fields of a new (or existing)
event, ↑/↓ should bump the focused unit. With modifiers, jump by a
larger step so the user isn't stuck at 1-unit-per-press:
- **Time (HH:MM)**: Shift = ±5 min, Ctrl = ±15 min.
- **Day**: Shift = ±3 days, Ctrl = ±7 days.
- **Month**: Shift = ±3 months, Ctrl = ±6 months.
- **Year**: Shift = ±2 years, Ctrl = ±5 years.
**Resolution.** Kept the native `<input type=date|time>` (no custom
segmented editor) and intercepted Shift / Ctrl+arrows on keydown:
- `bumpTime(value, deltaMin)` updates the input's value by the
  requested minutes, wrapping at midnight.
- `bumpDate(value, deltaDays)` walks the date, respecting
  month/year rollover.
- `handleTimeArrowMods` / `handleDateArrowMods` apply the deltas
  on Shift (5min / 3days) and Ctrl/Cmd (15min / 7days). Bare
  arrows still hit the browser default ±1 min / ±1 day.
- The four input sites (start/end date+time) gained `onKeyDown`
  hooks + a tooltip documenting the steps.
**Resolution (month / year jumps).** The browser still doesn't
expose which segment of `<input type=date>` is focused, so instead
of a segmented editor the month/year steps are surfaced through
dedicated **Alt chords** that don't depend on the focused segment:
`Alt+↑/↓` = ±1 month, `Alt+Shift+↑/↓` = ±1 year. `bumpDate` was
generalized to `bumpDateBy({ days, months, years })` (month steps
clamp the day to the last valid day of the target month, e.g.
Jan 31 +1mo → Feb 28). Both date-input tooltips document the full
set (Shift 3d · Ctrl/Cmd 7d · Alt 1mo · Alt+Shift 1yr). This
delivers the capability the original spec wanted (not being stuck
at ±1 for month/year) while keeping the native input.

### Calendar: recurring events — ✅ presets + custom-RRULE editor + per-occurrence detach all done
**Task.** Today the composer doesn't expose RRULE / EXDATE — every
event is one-off. The user wants real recurrence (daily, weekly,
monthly, yearly, custom).
**Resolution.** Shipped the preset half of the feature:
- `NewVEventArgs` and `VEventPatch` gained an `rrule?: string`
  field. `buildVEvent` writes it via
  `ICAL.Recur.fromString(rrule)`; `updateVEvent` writes when
  defined (string → set, null → remove, undefined → leave alone
  so an edit can't accidentally drop a complex RRULE).
- Composer gained a "Repeats" dropdown: Does not repeat / Daily /
  Weekly / Monthly / Yearly. `detectPreset(ev.rrule)` matches the
  source against the bare FREQ presets on mount; complex RRULEs
  (BYDAY / COUNT / UNTIL / INTERVAL) surface a sixth
  "Custom (preserved)" option that keeps the original by passing
  `rrule: undefined` to the patch path.
- On save, the dropdown maps to `FREQ=DAILY` etc. (or null to
  remove). Recurring events render in the grid via the existing
  ical.js expansion path — no changes needed there.
**Follow-up (this batch).** Custom-RRULE editor shipped.
`EventComposer` gained an inline `<CustomRruleBlock>` that
appears when "Custom…" is selected in the Repeats dropdown.
Surface: **Every N {day|week|month|year}s** (INTERVAL), a
**weekly weekday picker** (BYDAY — MO TU WE TH FR SA SU pill
toggles, only shown when FREQ=WEEKLY), and a **termination**
radio group (Never · After N occurrences · Until DATE). Three
helpers landed alongside it: `parseRruleToCustom(rrule)` reads
an existing RRULE into the editor model (tolerant of positional
prefixes like `1MO` / `-1FR` by stripping the number),
`serializeCustomRrule(state)` emits a canonical
`FREQ=…;INTERVAL=…;BYDAY=…;COUNT/UNTIL=…` string, and
`customSupportsRrule(rrule)` checks whether the editor's
surface can fully express a stored RRULE (only `FREQ` /
`INTERVAL` / `BYDAY` / `COUNT` / `UNTIL` / `WKST` are
supported). The composer combines `customDirty` (user touched
the form) and `sourceCustomEditable` (source RRULE is within
the supported subset) to decide whether `Save` emits the
freshly-serialised RRULE or sends `undefined` to preserve the
source verbatim — so a monthly-by-positional-weekday or
BYMONTHDAY rule survives untouched until the user explicitly
edits the form, at which point the new RRULE replaces the old
(with a one-line warning shown in the block: "Editing any
field below will replace it"). The dropdown's "Custom"
option is now always selectable; when the source has a
preserve-only RRULE it labels as "Custom (preserved)".
**Follow-up (this batch).** Monthly BYMONTHDAY ("on day 15") and
positional BYDAY ("the 3rd Tuesday") now have editor surface.
The `CustomRrule` model gained `monthlyMode: 'day' | 'weekday'`
plus `monthDay`, `monthWeekN` (1/2/3/4/5/-1 for first/.../last),
and `monthWeekday`. `parseRruleToCustom` reads BYMONTHDAY and a
single positional `BYDAY=NWW` into those fields (FREQ-aware
since BYDAY means different things under WEEKLY vs MONTHLY).
`serializeCustomRrule` emits `BYMONTHDAY=N` for the day mode or
`BYDAY=NWW` for the weekday mode under FREQ=MONTHLY.
`customSupportsRrule` now does FREQ-aware validation (bare
weekday list under WEEKLY/DAILY; single positional under
MONTHLY/YEARLY; single day-of-month for BYMONTHDAY only on
MONTHLY; anything else → preserve verbatim). The editor's
MONTHLY block has two radio rows: "Day [select 1..31] of the
month" and "The [first/second/third/fourth/fifth/last]
[weekday]". Picking either commits both the mode and the
specific value in one update so the rule stays consistent.
**BYSETPOS / multi-position — ✅ done.** The monthly-by-weekday
model went from a single `monthWeekN`/`monthWeekday` pair to
`monthWeekdays: Set` × `monthPositions: Set`. One weekday × one
position still serializes to the familiar `BYDAY=1MO`; anything
wider emits `BYDAY=<days>;BYSETPOS=<positions>`, so "last weekday
of the month" (`BYDAY=MO,TU,WE,TH,FR;BYSETPOS=-1`) and "1st & 3rd
Monday" are now authored, not just preserved. The parser also
normalizes equivalent positional BYDAY (`1MO,3MO` →
`MO;BYSETPOS=1,3`); rules BYSETPOS can't express losslessly
(`1MO,1FR` = independent days, bad ordinals like `-2`, YEARLY
BY\* which we'd drop on re-serialize) still round-trip verbatim.
Both the calendar `CustomRruleBlock` and task `RecurrenceEditor`
swapped the two ordinal/weekday `<select>`s for multi-select
toggle pills (positions + weekdays) with a hint explaining the
cross-weekday "Nth occurrence" semantics. Verified with 20
parse↔serialize↔support round-trip assertions.
**Still deferred.** BYWEEKNO, BYYEARDAY, BYMONTH, EXDATE authoring
— all roundtrip via the preserve-verbatim path.

**Per-occurrence detach.** Already wired —
`RecurrenceScopeModal` (this / following / all) pops when the
user edits or deletes a recurring occurrence from the composer
or the right-click popover, and `runRecurScope` in CalendarView
dispatches to the `addExdate` / `truncateUntil` /
`detachedEvent` / `newSeriesFrom` helpers in
`services/recurrence-edit.ts`. Verified in code 2026-05-27.

### Contacts: Ctrl+F should also focus the list zone, not just the search input — ✅ done
**Task.** Earlier polish made Ctrl+F focus the search input. The
follow-up: also set `focusZone` to 'list' so the inactive-zone
fade lifts off the contact list (currently the search input
focuses but the list pane stays at the inactive opacity).
**Resolution.** `ContactsView`'s Ctrl/Cmd+F handler now calls
`setFocusZone('list')` before `searchRef.current?.focus()`. The
inactive-fade lifts off the contact list pane immediately, the
search input gets focus + selected text, and the user can keep
arrow-navigating after typing without a second key combo.

### Contacts: full vCard editor parity — ✅ done (NICKNAME / ANNIVERSARY / RELATED / PHOTO upload + crop all in)
**Task.** Today the editor covers `FN / N / ORG / TITLE / emails /
phones / URLs / addresses / BDAY / NOTE / categories`. The user
wants the full default vCard surface — photo upload + region
crop, IM handles, anniversaries, related-name links, etc.
**Plan sketch.**
- **Photo**: file picker → resize to a reasonable max (256 px
  long edge) → base64-encode as vCard 4.0 `PHOTO:data:image/...`.
  Add a crop/focus selector before the encode step (canvas
  drag + scroll-to-zoom; persist crop region so re-uploading
  the same image is one click).
- **Anniversary** (`ANNIVERSARY` per RFC 6350).
- **Nickname** (`NICKNAME`).
- **Related** (`RELATED;TYPE=spouse:Jane Smith`).
- Each new field follows the same parser/serializer pattern
  `services/vcard.ts` already uses for the existing fields.
**Resolution.** Three of the four landed; the photo crop UI is a
distinct piece of work and is left for a follow-up.
- `VCard` type gained `nickname: string`, `anniversary: string`,
  `related: VCardField[]`. `emptyVCard` initialises them; the
  ContactEditor's `cloneCard` deep-copies `related`.
- `services/vcard.ts`: NICKNAME / ANNIVERSARY / RELATED added to
  `MODELED` (so the preserved-line path doesn't double-emit them),
  parsed in `parseVCard` (NICKNAME collapses a comma list into a
  display string; ANNIVERSARY mirrors BDAY; RELATED uses
  `pickType` for the relationship token), and serialised in
  `serializeVCard` between Name and ORG (NICKNAME), and after
  BDAY (ANNIVERSARY + RELATED loop using `typeParam`).
- ContactEditor: nickname text field above org/title; birthday
  and anniversary now share a 2-column grid; new `FieldListEditor`
  for "Related" with a curated `RELATED_TYPES` dropdown (spouse /
  parent / child / sibling / friend / colleague / co-worker /
  kin / neighbor / agent / emergency / other) — unrecognised TYPE
  tokens from third-party cards still round-trip via TypeSelect.
- ContactCard view: nickname appears in quotes next to the display
  name in the header; birthday + anniversary share a 2-column
  Section when either is set; "Related" lists each entry with its
  relationship badge.
- ContactsView search now matches against nickname too.
**Follow-up (this batch).** Photo upload + crop UI shipped.
`services/vcard.ts` was extended: `PHOTO` joined `MODELED` and
`serializeVCard` now emits the line straight from `card.photo` (a
complete `data:image/...;base64,...` URI — the parser already
normalised the various encodings into that shape). New
`components/contacts/PhotoCropModal.tsx`: a 280×280 preview canvas
with pointer-drag pan, mouse-wheel zoom toward the cursor, and a
zoom slider; output is rendered at 256×256 JPEG quality 0.85 via
`canvas.toDataURL`. The same transform from the preview is
replayed at OUTPUT_SIZE so "what you see is what you get".
`ContactEditor.tsx` gained a "Photo" block at the top of the form
(64px circular preview + Choose / Replace / Remove buttons), a
hidden `<input type=file accept="image/*">` ref'd by the buttons,
and a FileReader → data-URL → `PhotoCropModal` chain. The crop
modal honours Esc (cancel) and Enter (confirm). Existing
display-only PHOTOs already round-trip via the preserve-from path,
and adding PHOTO to MODELED + emitting it from the model is now
the canonical path on save.

### Contacts: app-specific identifier fields (Discord, Slack, …) — ✅ done
**Task.** vCard 3.0 has `X-AIM`, `X-SKYPE`, etc., for legacy IM
identifiers; vCard 4.0 standardised `IMPP` (instant messaging URI)
covering `xmpp:`, `aim:`, `irc:`, etc. For modern apps without a
URI scheme (Discord, Slack), the convention is custom `X-` props
or `IMPP` with a `tel:`-style placeholder.
**Resolution.** Added a first-class `messaging: VCardField[]` slot
to the `VCard` type. `services/vcard.ts` parses **both** IMPP and
X-SOCIALPROFILE into this slot (so cards from other clients
round-trip); on serialise everything emits as IMPP — minor lossy
conversion for X-SOCIALPROFILE sources, but the data survives.
Service token comes from the TYPE param when present, falling
back to the URI scheme prefix (`xmpp:`, `matrix:`, `aim:`, …) when
not. ContactEditor adds a new "Messaging" `FieldListEditor` row
with a curated service dropdown (Discord, Slack, Telegram, Signal,
Matrix, XMPP, IRC, Skype, AIM, ICQ, Jabber, other) — unknown
services in third-party cards are preserved by `TypeSelect`'s
unrecognised-value handling. ContactCard renders an extra
"Messaging" section in view mode listing each handle with its
service badge.

### Contacts: sort the address books AND the contact list (both with reverse) — ✅ done
**Task.** Tasks has a sidebar sort + reverse toggle; contacts
should mirror it for **both** the address-books column AND the
contact-list column. Sort axes for each:
- **Books**: name only (no counts that vary).
- **Contacts**: name (FN) / first name / last name / recently
  added / recently modified, with a reverse toggle.
**Resolution.** Sort state lives in `ContactsView` and persists
via localStorage:
- `ete-sthetic.contacts.booksSort.reverse` (boolean).
- `ete-sthetic.contacts.contactsSort.axis` (`'fn' | 'given' | 'family'`).
- `ete-sthetic.contacts.contactsSort.reverse` (boolean).
Shipped through `ContactsSettingsPopover` as a new "Sort"
subsection with three rows: Books · reverse (toggle), Contacts ·
by (dropdown), Contacts · reverse (toggle). The books-pane
`useMemo` runs `sortBooks(liveBooks(addressBooks), reverse)`; the
contact-list `filtered` `useMemo` runs `sortContacts(...,
axis, reverse)` before filtering by search.
**Follow-up (this batch).** "Recently added" / "recently modified"
axes shipped. `ContactItem` gained `mtime: number | null`
(`types.ts`); `services/etebase.ts::listContactItems` reads
`item.getMeta().mtime` per row, `createContact` writes `Date.now()`
and returns it, `updateContact` reads the post-setMeta value off
the item. `services/contactsnapshot.ts` was extended with an
optional `mtime` field in the stored shape (back-compat — old
snapshots decode with `mtime: null` until a fresh sync repopulates
it). `sortContacts` in `ContactsView` got a numeric branch for
the two mtime axes: sort by mtime descending (newest first); rows
with `null` mtime are pinned to the end regardless of reverse —
they're missing data, not "ancient". The ContactsSettingsPopover
"Contacts · by" dropdown gained the two new options ("Recently
modified", "Recently added"). The two axes share the mtime today —
etebase doesn't expose a separate creation timestamp; if it ever
does, "Recently added" can switch to it without other plumbing
changes.

### Contacts: move a contact between address books — ✅ done
**Task.** No way to relocate a contact to another address book. The
EteSync data model has no per-contact "archive" state, so the
idiomatic way to keep "old contacts I'll never need but don't want
to delete" is a separate address book — which needs a move.
**Resolution.** `services/etebase.ts::moveContactsToCollection` is a
1:1 mirror of `moveTasksToCollection`: copy raw content+meta into the
destination, commit, delete from the source, then **verify on the
server** that the source deletes stuck (one retry, then a loud error
that leaves the destination copies for a manual retry — copy-then-
delete must never silently leave the original behind). Returns the
re-parsed `ContactItem[]` for the destination. `ContactsView` adds a
right-click menu on each contact row with a "Move to “{book}”" item
per other live book (hidden/archive books included, flagged
"(archived)"), plus Delete. `handleMoveContact` is optimistic:
drops the row from the source's cached list, clears the selection if
it was the moved one, and splices into the destination only if that
book is already hydrated. A disabled "create another book first"
item shows when there's nowhere to move to.

### Contacts: hide / archive an address book — ✅ done
**Task.** Mirror the calendar's hide toggle so an "Archive" address
book can be collapsed out of the way (the other half of the archive
workflow above).
**Resolution.** `hiddenBooks: Set<string>` persisted to
`ete-sthetic.contacts.hiddenBooks` (JSON array). Unlike the
calendar's session-only `hidden` set, this persists across restarts —
an archive book is meant to stay collapsed indefinitely. The books
sidebar splits into `visibleBooks` (main list) and `hiddenBooksList`
(a collapsed "Hidden (N)" group at the bottom that expands on click;
rows render dimmed, stay selectable, and right-click to "Show
(unarchive)"). The main list's right-click menu gains "Hide
(archive)"; `hideBook` switches the active book to the first other
visible book before hiding so the list never lingers on an archived
book's contacts. Hidden books still background-sync (cheap deltas).

## Backlog (queued 2026-05-25)

### Calendar: contact birthdays with group-based visibility — ✅ done (month view + DayPopover + TimeGrid + YearGrid badge)
**Task.** Surface contact BDAYs in the calendar grid as a built-in
overlay (so the user sees friends'/family's birthdays alongside
events without manually duplicating them as VEVENTs). Visibility
must be controllable **by contact group** (vCard `CATEGORIES`):
e.g. "Family" and "Close friends" always visible, "Extended /
acquaintances" off by default — birthdays of people outside the
user's inner sphere shouldn't clutter the calendar. Implementation
sketch: a virtual "Birthdays" calendar fed from the contacts cache
(no etebase round-trip), repeats yearly off each BDAY; a filter
panel under the calendar's birthday toggle exposes the list of
known categories with show/hide checkboxes (mirroring the existing
calendar show/hide pattern). Honours both vCard 3.0 `YYYY-MM-DD`
and 4.0 `YYYYMMDD` / partial `--MM-DD` (no year). Read-only — no
inline edit, clicking the entry opens the underlying contact.
**Resolution.**
- New `services/birthdays.ts` — `loadCalBirthdays` reads from the
  warm contacts in-memory cache (zero extra network when the user
  has already opened contacts this session) and falls back to a
  direct `listAddressBooks` + `listContactItems` cold fetch
  otherwise. `parseBday` accepts vCard 3.0 `YYYY-MM-DD`, vCard 4.0
  `YYYYMMDD`, and the year-omitted `--MM-DD` / `--MMDD` partial
  form; free-form values (`circa 1990`) are silently skipped.
  Helpers: `bdayCategoriesIndex`, `isBdayVisible`, and the
  `BDAY_UNCATEGORISED` sentinel for "contacts without any
  CATEGORIES" so the user can hide those without inventing a
  category name. Multi-category contacts are visible as long as
  any one of their tags is on (mirrors how the user thinks).
- `services/calstore.ts` gained `birthdays` + `showBirthdays` +
  `hiddenBdayCategories` so module switches preserve the overlay
  state; CalendarView mirrors render state into it on every change
  (same pattern `tasks` already uses).
- `CalendarView` loads birthdays alongside tasks in `loadAll`,
  memoises a `birthdaysByDay: Map<dayKey, CalBirthday[]>` that
  expands the recurring month/day across every visible year (skips
  Feb 29 in non-leap years rather than silently moving the date),
  and exposes the count of distinct categories via
  `bdayCategoriesIndex` for the settings panel. Persisted prefs:
  `cal.showBirthdays` (off by default — opt-in, so the calendar is
  visually unchanged for users who don't want it) and
  `cal.hiddenBdayCategories` (JSON array of hidden category names).
- `MonthGrid` + `DayPopover` render birthday rows beneath tasks in
  the day cell — 🎂 + contact name, hover-tooltip annotates the
  age the contact turns when the BDAY has a year. Clicking
  dispatches `CONTACT_OPEN_EVENT` (new in `App.tsx`).
- `App.tsx` listens for `CONTACT_OPEN_EVENT`: force-enables the
  contacts module if disabled (the user explicitly clicked a
  contact — silently dropping the click would be worse), switches
  to it, and stashes the request in `pendingContactOpen` state
  passed down to `ContactsView` as a prop. `ContactsView` accepts
  `pendingOpen` + `onPendingOpenConsumed`; an effect drives the
  book switch + selection on prop change and clears the stash via
  the callback. If the requested book isn't active, `selectBook`
  fires (which triggers its own snapshot load + delta sync) and
  the effect re-runs once `activeBook` settles.
- `CalendarSettingsPopover` got a "Contact birthdays" toggle in
  the Display section and a new collapsible "Birthday categories"
  section that's only rendered when the toggle is on and there's
  at least one known category. Per-category checkboxes mirror the
  existing calendar show/hide UX; the uncategorised sentinel
  renders as a `(no category)` italic row.
### Calendar: contact birthdays — YearGrid follow-up ✅ done
`YearGrid` now shows a `🎂 N` badge in each mini-month's header when
the month has any visible birthdays. Count is derived inline from
the per-day map already passed for the other views; only days whose
`getMonth()` matches the cell's month are counted, so the leading /
trailing days from neighbouring months in `monthGridDays` don't
double-count. `CalendarView` threads `birthdaysByDay` through to
`YearGrid` alongside its existing `byDay` prop.

**Follow-up (TimeGrid batch).** Birthdays now also render in `TimeGrid`
(day / week / 3-day views) as a dedicated strip directly under the
all-day spanning bars. Per-day single-day chips (🎂 + contact name),
same hover-tooltip with age-when-applicable, same `onOpenBirthday`
handler that routes through `CONTACT_OPEN_EVENT` → contacts module.
The strip only renders when at least one day in the visible range
actually has a birthday, so the empty row never pushes the time
body down. `CalendarView` passes `birthdaysByDay` + `openBirthday`
through; the existing `showBirthdays` filter and per-category
visibility apply unchanged (the map handed to TimeGrid is already
filtered).
**Done in YearGrid follow-up batch.** Each mini-month header now
carries a small `🎂 N` count when the month has any visible
birthdays (see the YearGrid entry above for details).

### Calendar: weather overlay — ✅ month view + history + city search + hourly strip + settings all done
**Task.** Show weather info inline in the calendar so the user can
plan around forecasts (outdoor events, travel days). Open
questions: API (Open-Meteo is free + no API key, good fit for a
local-first app) vs. scraping (fragile, blocked by Tauri's HTTP
plugin needing per-host allowlist anyway). Default to Open-Meteo
unless we hit a coverage gap. Display: a small icon + high/low in
each day cell on month view; an hourly strip across the top of
week/day views. Settings: location (manual lat/lng or city search),
unit toggle (°C / °F), refresh cadence (mirrors the adaptive-sync
prefs grid). Cache in localStorage with a short TTL so view
switches don't re-hit the network.
**Resolution.**
- **Service.** New `services/weather.ts` wraps Open-Meteo's
  `/v1/forecast` endpoint (free, no key) via the Tauri http plugin
  added for ICS subscriptions — no CORS, no preflight. One request
  returns 7 days of daily max / min / weather-code in the local
  timezone (`timezone=auto`), so each entry's `time[i]` lines up
  with the existing `dayKey()` format used by `byDay` /
  `tasksByDay` / `birthdaysByDay` for O(1) lookup.
- **Storage.** Three localStorage keys (`weather.location`,
  `weather.units`, `weather.refreshMin`) for the user's
  preferences plus a `weather.cache` blob (fetched-at, source
  location/units, daily entries) so a module switch or app
  restart paints yesterday's forecast immediately while the next
  fetch lands. The on-mount effect re-fetches only when the cache
  is for a different location/units or older than the refresh
  window — a re-render with a fresh cache is a no-op.
- **WMO mapping.** `weatherIcon(code)` returns the canonical
  emoji bucket (☀️ / 🌤️ / ☁️ / 🌫️ / 🌦️ / 🌧️ / ❄️ / 🌨️ /
  ⛈️); `weatherLabel(code)` returns the human-readable phrase
  for the tooltip. Codes outside the table fall back to `·`
  rather than misleading text.
- **MonthGrid render.** Day-cell header row gained a small weather
  badge next to the date number — `<icon> <min>°/<max>°`, with
  the tooltip carrying the full label + unit. Lives inside the
  fixed `DATE_ROW_PX` strip so it doesn't push events down; tabular
  numerals keep the temps aligned across rows.
- **Settings.** New "Weather" SettingsSection in the calendar
  popover. Lat/lng inputs validate range (−90..90 / −180..180,
  inline danger border on invalid), optional label for display.
  Apply / Off / Refresh buttons; Units dropdown (°C / °F);
  Refresh-every dropdown reusing the `WEATHER_REFRESH_OPTIONS`
  grid (Manual / 30 min / 1 h / 4 h / 12 h, default 1 h). Shows
  the last fetch time, surfaces fetch failures inline with a
  `role="alert"`.
- **Periodic refresh.** Re-fetch fires automatically when the
  user changes location / units, and on a `setInterval` matching
  `refreshMinutes` (skipped when set to 0 / Manual).
- **History (past_days).** `fetchWeather` now accepts a `pastDays`
  argument (default reads `cal.weather.pastDays` localStorage,
  itself defaulting to 14). Open-Meteo's forecast endpoint takes a
  `past_days` param up to 92 in the same single request, so the
  user gets observed weather alongside the upcoming forecast with
  no extra round-trips. The cache shape gained an optional
  `pastDays` field so the staleness check forces a refetch when the
  user changes the horizon; older caches without the field decode
  as undefined and are treated as stale (one auto-refresh, then
  fine). Settings popover added a "History" select with options
  0/7/14/30/60/92 days (`WEATHER_PAST_DAYS_OPTIONS`); 0 reads as
  "Forecast only". `MonthGrid`'s existing `weatherByDay.get(k)`
  lookup serves past dates the same way as future ones, so no UI
  change was needed beyond the new control.
**Deferred.**
- **Hourly strip ✅ done (this batch).** Same Open-Meteo
  forecast endpoint now sends `hourly=temperature_2m,weather_code`
  alongside the daily request — a single round-trip, no second
  network path. `services/weather.ts` exports a new
  `HourlyForecast` shape keyed by `YYYY-MM-DD@HH`, plus a
  `WeatherFetchResult = { daily, hourly }` for the return. The
  cache shape gained an optional `hourly` field (back-compat —
  older caches decode as empty until the next refresh repopulates).
  `CalendarView` indexes the array into a `Map<string,
  HourlyForecast>` via `weatherByHour` and threads it to
  `TimeGrid` alongside `weatherUnits`. `TimeGrid` renders a thin
  strip between the day-header row and the all-day bars: one
  cell per day subdivided into 4 chips at 00/06/12/18, each
  showing the WMO icon + rounded temp (tooltip carries the full
  weather label + unit suffix). The strip only renders when at
  least one of the 28 sample slots in the visible range has
  data, so empty windows don't waste vertical space.
- **City search ✅ done (this batch).** New `geocodeCity(query)`
  in `services/weather.ts` hits Open-Meteo's free geocoding
  endpoint (no key, max 10 results, language `en`). The Weather
  settings block in `CalendarSettingsPopover` gained a
  `<CitySearch>` row above the lat/lng inputs: query input + Enter
  / Search button, results list with name + admin1 + country.
  Clicking a row writes the location via the existing
  `onSetLocation` (`label` becomes "Name, Region, Country"). The
  lat/lng inputs still work for power users / no-result fallbacks.
- Year view doesn't render weather. Year cells are tiny and the
  forecast horizon is only 7 days, so the value is low.

### Settings: sub-panels / scrollable "more settings" with side nav — ✅ done across all three modules
**Task.** The tasks settings popover is getting crowded — Hide
completed · Phone-friendly priority · Theme · Accent · Zoom (×3) ·
Inactive-zone fade (×3) · Task row counters · Hints · Modules ·
Sync (×3) · Account. Two paths, possibly together:
- **Sub-panels.** Group the popover into collapsible sections so
  e.g. "Sync" expands inline into its three cadence dropdowns
  rather than them all being flush at the same level.
- **"More settings" full window.** A separate scrollable settings
  window (modal or its own view) with a left-side hierarchy (Sync
  / Display / Modules / Account / …) for quick navigation, mirroring
  the standard OS settings pattern. The popover stays for the
  highest-frequency toggles; the full window holds the long tail.
Apply the same pattern across all three modules' settings popovers
(tasks / contacts / calendar) so the layout is consistent.
**Resolution.** Sub-panels shipped across all three popovers via a
shared `SettingsSection` primitive (`components/SettingsSection.tsx`)
and a persistence service (`services/settingsSections.ts`). Each
section has a clickable header — chevron + uppercase label — that
toggles its body inline; collapsed state persists per-section in
localStorage under `ete-sthetic.settings.sections.<id>` and only
the non-default (closed) state is written, so storage stays clean
and the popovers look identical to before until the user
explicitly collapses something. SETTINGS_SECTIONS_CHANGED_EVENT
keeps multiple open popovers in lockstep — same pattern hints /
inactive-opacity / module-flags use.
Section ids:
- Tasks: `tasks.display` (the Hide/Phone/Dark triplet, newly
  grouped — was flat), `tasks.zoom`, `tasks.sync`, `tasks.accent`
  (the swatches + hex picker block — was a bare `<div>` with a
  `border-t`, now a proper section), `tasks.help`, `tasks.row`.
- Contacts: `contacts.zoom`, `contacts.sync`, `contacts.sort`,
  `contacts.help`.
- Calendar: `calendar.display`, `calendar.zoom` (helper text now
  inside the collapsing body), `calendar.sort`, `calendar.night`
  (helper text inside the body too).
- Shared (collapse state mirrors across modules): the embedded
  `InactiveOpacitySettings` (`shared.inactiveOpacity`),
  `ModuleToggles` (`shared.modules`), and the `Account` block
  (`shared.account`).
**Follow-up (this batch).** Added a "More settings…" button at the
top-right of the tasks `SettingsPopover` header that swaps the
compact frame for a new `SettingsWindow` modal. The window is a
centered card (max 900×80vh) with a left-side hierarchy nav
(Display / Zoom / Sync / Accent / Help / Task row /
Inactive-zone fade / Modules / Account) and a scrollable right pane
holding the exact same `SettingsSection` blocks the popover uses.
Clicking a nav entry calls `scrollIntoView({ behavior: 'smooth' })`
on the matching `[data-section-id]` anchor (`SettingsSection` now
emits this attribute on its outer `<div>`); an IntersectionObserver
on the scroll container keeps the active nav row highlighted as the
user scrolls. Esc + backdrop-click dismiss the window; the popover's
outside-click handler is gated on `!windowOpen` so it doesn't fight
the modal. `SettingsSection` gained a `forceOpen` prop that bypasses
the saved collapsed state and hides the chevron — the window forces
every section open so the left-nav stays the single navigation
mechanism. `InactiveOpacitySettings` + `ModuleToggles` got matching
optional `forceOpen` props so they participate.
**Follow-up (this batch).** Both `ContactsSettingsPopover` and
`CalendarSettingsPopover` got the same "More settings…" button and
`SettingsWindow` swap as the tasks popover. The mechanical refactor
matched the tasks one (extract `body` fragment, define a `SECTIONS`
array for the left nav, gate the outside-click effect on
`!windowOpen`, force every `SettingsSection` open inside the
window). Calendar's `SECTIONS` conditionally includes
"Birthday categories" only when the user has the birthdays overlay
on and there's at least one known category — same condition that
gates rendering of the section itself, so the nav doesn't link to
a missing target. All three modules now share the same compact /
expanded settings UX.

### Tasks: Alt+→ at the top of a sort group should indent under the row below — ✅ done
**Task.** Alt+→ today indents under the *previous* visible sibling.
If the focused subtask is sorted to the top of its parent's
children (e.g. it's the highest-priority child under priority
sort), there is no previous sibling — so Alt+→ no-ops and the user
is stuck: they can't ever make it a sub-task because the sort keeps
putting it first. Change the no-op-at-top case to instead indent
under the *next* visible sibling (so the row becomes a child of
the task BELOW it). At the bottom of the group the existing
"previous sibling" semantics still apply. Edge case: if the row is
the only child (no previous and no next sibling), Alt+→ still
no-ops — there's no valid parent in either direction.
**Resolution.** Alt+→ branch in
[`MainView.tsx`](src/components/MainView.tsx) now picks
`loc.siblings[loc.index - 1] ?? loc.siblings[loc.index + 1]` as the
new parent and only bails when both neighbours are missing. So a
high-priority subtask sorted to the top of its group can now be
indented under the row below it; a row in the middle of its group
keeps the previous-sibling semantics; a true single-child row still
no-ops as documented.

## Backlog (queued 2026-05-29)

### Task row: split due date vs. time visually — ✅ done
**Task.** When a task carries a due *date-time* (not just a date), the
row currently renders the raw ISO string — e.g. `2026-05-31T12:00:00`
jammed together as one chip. Should split into something like
`31 May · 12:00` so date and time read separately at a glance.
**Where.** `formatDue` in
[`src/components/TaskTree.tsx`](src/components/TaskTree.tsx) at L298.
Its regex `^(\d{4})(\d{2})(\d{2})` only matches the iCal compact form
(`20260531T120000`); a hyphenated value like `2026-05-31T12:00:00`
falls through and returns the raw string verbatim — which is what's
on screen.
**Plan sketch.**
- Accept both shapes: `YYYYMMDD(THHMMSS)?` *and*
  `YYYY-MM-DD(THH:MM(:SS)?)?` (the rendering surface picks whichever
  the upstream value happened to use; `vtodo.ts` writes the compact
  form on save, but legacy/imported items may not).
- When a time component is present and isn't `00:00`, render it as a
  second visual unit: e.g. `today · 12:00`, `tomorrow · 12:00`,
  `31 May · 12:00`. When the time is exactly midnight, keep the
  date-only label (treat as "all-day"-ish).
- Style choice for the second unit: separate small span with
  `text-text-faint` so the date stays the primary read.
- Update the matching test/sort path if any (priority/due sort already
  uses the raw string lexicographically — that's still correct for
  both formats since YYYY-MM-DD sorts the same as YYYYMMDD).
**Resolution.** `formatDue` now returns `{ label, time }` instead of a
bare string. The regex accepts both the compact iCal form and the
hyphenated ISO form (`^(\d{4})-?(\d{2})-?(\d{2})(?:T(\d{2}):?(\d{2})…)?`).
A time component that isn't exactly `00:00` is surfaced as a second
visual unit — the row renders `31 May` then `· 12:00` in a
`text-text-faint` span so the date stays the primary read; exact
midnight stays date-only (all-day). The due sort path is unchanged
(still lexicographic on the raw string, correct for both shapes).

## Known issues

Things that have been observed misbehaving but haven't been root-caused
yet. These get tracked here (not in the polish queue) so they're visible
without committing to a specific fix.

### Moving a task/contact left it in BOTH lists (duplicate across clients) — ✅ fixed 2026-06-06
Observed on a phone (a second EteSync client): a task moved to another
list appeared in the destination AND stayed in the original. Root cause:
`moveTasksToCollection` / `moveContactsToCollection` are copy-then-delete
(Etebase has no native move). The destination copy committed, but the
source delete reused a **cached item handle** and went through
`transaction()` — optimistic-concurrency-checked — so a stale etag (e.g.
refreshed by a background sync, now firing every 15 min on the active
list) made the delete reject. The copy was already on the server →
duplicate. The desktop hid it via the optimistic in-memory removal, so
no error was obvious. **Fix:** fetch the source items FRESH from the
server right before deleting (current etag, current content for the
copy) and force the deletion with `batch()` instead of `transaction()`,
so an unrelated collection change can't block a removal we intend. The
existing verify-and-retry (re-fetch + re-delete, then a loud "move
incomplete" error) stays as the backstop; on failure the worst case is
a recoverable duplicate, never data loss.

### Moved task still showed on the phone (calcarddav bridge can't match content-less tombstones) — ✅ fixed 2026-08-17
The 2026-06-06 fix made the server-side delete reliable, but a deeper
issue remained: a task moved on the computer (weekly → monthly) showed
in BOTH lists on the phone, while ete-sthetic itself looked clean.

Root cause: `Item.delete()` defaults to `preserveContent = false`, which
strips the VTODO/VEVENT/vCard blob from the tombstone. The phone
(tasks.org, via the `etesync-calcarddav` bridge) matches tombstones to
CalDAV entries by the UID **inside the content**. A content-less
tombstone has no UID to match, so the bridge can't tell tasks.org which
VTODO to delete — the original task lingers on the phone forever. The
desktop keys off the etebase `isDeleted` flag (not the content), so it
drops the tombstoned item from its cache and looks clean.

Confirmed against the server: the WEEKLY collection had a tombstone for
the moved item with `deleted = true` but empty content. The phone's
tasks.org cache kept showing the original revision because the bridge
never told it to delete.

**Fix:** every item-level delete now calls `item.delete(true)` (preserve
content) so the tombstone keeps the original VTODO/VEVENT/vCard blob.
The bridge reads the UID out of the preserved content, matches the
CalDAV entry, and propagates the delete. Applied to:
`moveTasksToCollection`, `moveEventToCollection`,
`moveContactsToCollection` (first pass + retry), `deleteTasks`,
`deleteEvent`, `deleteContact`. The collection-level `deleteCollection`
is left as-is — collection tombstones are matched by collection UID,
not item content.

### Settings (sort, zoom, widths, …) reset on every relaunch — ✅ fixed 2026-06-06
Root cause: settings live in the WebView's `localStorage`, which is keyed
by **origin**. Launching from a dev server (`http://localhost:5173`) vs.
the bundled app (`tauri://localhost`) — or any origin change — gives each
its own empty localStorage, so settings appeared to reset. (Session +
data snapshots survived because they use the Tauri store, a fixed file in
the app config dir.) **Fix:** `services/prefs.ts` bridges localStorage to
that same durable store — `hydratePrefs()` (awaited in `main.tsx` before
anything reads settings) restores the mirror into localStorage on
startup, and a patched `setItem`/`removeItem` debounce-flushes every
later write back. Zero call-site changes; localStorage stays the sync
read path, the store is the cross-launch source of truth. Only keys the
app owns (`ete-sthetic*`, `cal.*`) are mirrored.

### Tasks pane stuck at "Loading tasks…" until manual refresh — ✅ root-cause fix shipped 2026-05-28
Observed 2026-05-23, intermittent. After certain sessions (likely
following an HMR reload while developing other modules, e.g. contacts),
the tasks pane sits on "Loading tasks…" indefinitely and only loads
after the user clicks a per-list / sync-all refresh button — and when
it does load, it reads from etebase rather than the local snapshot, so
the local cache benefit is lost for that session.

**Where the gate lived.** The trigger in
[`MainView.tsx`](src/components/MainView.tsx) (`fetchCollection` trigger
effect, gated on `!hydrated || !activeUid`) only fires after the
disk-hydration effect's `finally` block runs `setHydrated(true)`. If
that `setHydrated(true)` didn't land for the current mount, the
trigger never fired and only a manual sync recovered (it calls
`fetchCollection` directly, bypassing the gate).

**Likely cause (unconfirmed).** Vite/Tauri HMR + React strict-mode
interaction with the hydration IIFE's `cancelled` flag, where the
`if (!cancelled) setHydrated(true)` guard skipped on a mount that had
been logically replaced. Possibly something else upstream — the
contacts module changes that preceded the observation don't touch this
path (lazy-loaded, separate snapshot prefix, no taskstore mutation), so
the contacts work didn't introduce it but may have exposed it via
extra HMR churn.

**Defensive fix.** Added a 2-second safety timeout in the hydration
effect that force-sets `hydrated = true` if the disk pass hasn't
finished by then. Happy path unchanged (the `finally` clears the
timer; the cleanup return also clears it on unmount). When the safety
timer does fire, we skip the cold-cache optimisation for that session
and fall through to a normal network sync — the "Loading tasks…" line
clears within 2s no matter what, and `fetchCollection` populates the
items the same way a manual refresh would. Root cause not pinpointed,
but the symptom can no longer leave the pane stuck.

**Recurrence + root-cause fix (2026-05-28).** Reproduced again — even
the 2 s safety timer wasn't enough in some cold-start sessions
(observed after the App-level top-bar layout shipped). Root cause
turned out to be the trigger gate itself: the
`if (!hydrated || !activeUid) return` guard on the
`fetchCollection`-on-activeUid-change effect meant that any
condition where `hydrated` *stayed* false on cold start (state
batching collapsing the safety timer's `setHydrated(true)` into a
no-op, or the IIFE's cancelled-flag flow swallowing the call) left
the trigger permanently bailed. The hydrated gate was always just a
"don't fetch and then immediately overwrite with cache" optimisation;
the fetch is harmless without it — it upserts via `onBatch` and a
straggling hydration just replaces the bucket the fetch has been
filling, with the next batch re-upserting on top. Dropped the
`hydrated` dep entirely from
[`MainView.tsx`](src/components/MainView.tsx)'s
`fetchCollection`-trigger effect (kept the periodic-refresh effects
gated since they're cosmetic). Cold start now fires
`fetchCollection(activeUid)` as soon as the collections-load effect
populates the active uid, regardless of whether the disk-hydration
pass has resolved.

## Long-term

Things that aren't on the active roadmap but are tracked here so the
thinking isn't lost if/when they come back around. Not commitments —
move an entry back up into the active queue (a "Backlog (queued …)"
section) if it's actually being scheduled.

### Module: Mail (proposed)
**Task.** A minimal mail client whose **primary job is surfacing
iTIP invitations** (`.ics` attachments with `METHOD:REQUEST`) so
they can be accepted straight into the calendar module in one
click. Reading regular mail is a bonus; rich features
(threading, search, HTML rendering, attachments beyond `.ics`)
are explicitly **out of scope for v1**.

**Compatibility.** Standard IMAP (read) + SMTP (send REPLY) so it
works with any provider that exposes them — Gmail (app password),
iCloud, Fastmail, self-hosted Dovecot/Postfix, Outlook /
Office365 (app password or basic IMAP; OAuth is v2). Outlook *the
desktop client* isn't a server — what we're really matching is
"any IMAP-reachable mailbox", which Outlook.com mailboxes are.

**Plan (v1 — minimum useful).**

*Storage / transport.*
- Tauri Rust backend gains two crates: `async-imap` (read) and
  `lettre` (send). Expose Tauri commands:
  `mail_login(account_id)`, `mail_list_folders(account_id)`,
  `mail_fetch_envelopes(account_id, folder, limit, since_uid?)`,
  `mail_fetch_body(account_id, folder, uid)`,
  `mail_send(account_id, raw_mime)`,
  `mail_set_flag(account_id, folder, uid, flag, set)`.
- Credentials stored in OS keychain via the `keyring` Rust crate
  (never localStorage). Account metadata (host, port, username,
  display name) in a JSON file in the app data dir — small enough
  not to need etebase round-tripping.
- Frontend `services/mail.ts`: thin wrappers around the Tauri
  commands; cold-cache snapshot of envelopes per folder
  (`mailsnapshot.ts`) mirroring `calendarsnapshot.ts`.

*iTIP detection.*
- When fetching a message body, walk MIME parts for
  `text/calendar` or `application/ics`. Parse with the `ical.js`
  already used by the calendar/contacts modules.
- Tag the envelope in the snapshot: `kind: 'invite' | 'reply' |
  'cancel' | 'normal'` based on the inner VCALENDAR's METHOD
  property.

*UI module.*
- New `MailView.tsx` modelled after `ContactsView`: three-pane
  layout (accounts/folders sidebar · message list · message
  detail), per-zone zoom + drag-resize + focus zone, same
  Ctrl+L/T/E navigation.
- List header has a filter chip defaulting to **"Invitations"**
  so the v1 use case is one click away; "All" shows everything.
- Invite detail pane shows organizer / time / location /
  description + **Accept / Decline / Tentative** buttons.
  Accept: writes the VEVENT into the user's default calendar via
  `services/etebase.ts::createCalendarItem`, updates the
  invite's PARTSTAT, sends a METHOD:REPLY back to the ORGANIZER
  via SMTP, and marks the mail `\Seen`.
- Reuse `Hint`, `ContextMenu`, drag-resize handles, settings
  popover patterns from the existing modules.

*Auth UX.*
- Per-account login flow: server (autodetected from email domain
  via well-known autoconfig endpoints for common providers,
  fallback to manual host/port + TLS toggle) + username +
  password / app password.
- **OAuth (Gmail / Microsoft Identity) is v2.** v1 ships
  IMAP/SMTP + app passwords only, keeps the surface small, and
  defers Office365 modern-auth restrictions to that round.

*Settings.*
- "Mail" subsection in the global settings popover: add /
  remove accounts, set the **default calendar** that Accept
  writes to, poll interval (mirrors the contacts adaptive-sync
  prefs grid: 0/1/5/15/30/60 min active, etc.).

*Out of scope for v1.*
- Compose (beyond the auto-generated METHOD:REPLY for RSVP),
  drafts, threading, search, HTML rendering, non-`.ics`
  attachments, multi-account merged inbox, IMAP IDLE push
  (polling on the contacts cadence is fine).

*Open questions / risks.*
- **Keychain on Linux.** The `keyring` crate uses Secret Service
  / DBus which works on most desktops but not in headless /
  remote setups. Document fallback: env-var or one-shot
  passphrase prompt that doesn't persist.
- **Office365 basic-auth deprecation.** Many orgs disable
  password-based IMAP. v1 explicitly says "needs an app
  password; OAuth in v2."
- **Duplicate VEVENT on Accept.** If the user already imported
  the `.ics` manually before clicking Accept, the calendar would
  get two. Mitigation: de-dupe by VEVENT `UID` before insert —
  iTIP invitations carry the canonical UID, and the
  quick-add-VEVENTs picker already implements this de-dup.
- **Sent-folder write.** SMTP doesn't append to Sent; we'd need
  to IMAP-APPEND the sent REPLY into the configured Sent folder
  (autodetect via the IMAP `SPECIAL-USE` extension, fallback to
  the literal "Sent" name).

**Dependency.** "Disable individual modules" (✅ done) is a
prerequisite if shipping Mail by default — users who never want a
mail client should be able to turn it off.
