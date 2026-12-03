# Tasks

The tasks module is the heart of ete-sthetic. It renders your VTODO
collections as a real parent/child tree and gives every common operation a
keyboard path.

## Layout

The tasks view (`MainView`) has three panes:

- **Lists sidebar** — your task collections (EteSync "lists"). Each syncs
  independently.
- **Task tree** (`TaskTree`) — the hierarchical task list for the active
  collection.
- **Detail panel** (`DetailPanel`) — full fields for the selected task; opens
  on demand.

## The task tree

Tasks nest via `RELATED-TO;RELTYPE=PARENT`. ete-sthetic builds the tree from
those links (see [`services/tree.ts`](/architecture/services#tree)) and keeps
the hierarchy intact rather than flattening it.

- **Create** — start an inline new task at the top of the active list
  (`Ctrl+N`). Creation is *optimistic*: the row appears immediately and
  reconciles when the write lands.
  - `Enter` commits and keeps the highlight put.
  - `Shift+Enter` commits and jumps to the new task (toggle in Settings →
    Navigation).
  - `Ctrl+Enter` commits and opens the new task in the detail panel.
  - All three are adjustable in Settings → Navigation — e.g. plain `Enter`
    can follow the new task instead of staying put.
- **Rename** — edit the summary inline.
- **Complete** — toggling completion cascades a fade over the subtree. Tasks
  that recur roll their due/start date forward instead of expanding into
  separate rows (see [Recurring tasks](#recurring-tasks)).
- **Delete** — also optimistic, with the subtree handled sensibly.

### Reparenting

Move a task around the hierarchy without touching the mouse:

| Key       | Effect                                    |
| --------- | ----------------------------------------- |
| `Alt`+`←` | Outdent (promote to its parent's sibling) |
| `Alt`+`→` | Indent under the previous sibling         |
| `Alt`+`↑` | Move up among siblings                    |
| `Alt`+`↓` | Move down among siblings                  |

You can also **drag and drop** tasks, including **across lists** — a
cross-list move re-homes the task in the target collection.

::: warning Duplicate UIDs
If two items in the same list share a VTODO `UID`, parent/child links (which
reference UIDs) can only resolve to one of them, so the others' nesting is a
best-effort guess. Such nodes are flagged in the UI so the ambiguity is
visible and fixable.
:::

## Priorities

Tasks carry a priority `0–9` (iCalendar `PRIORITY`). With a task selected,
press a number key `0`–`9` to set it directly. Sorting and filtering can key
off priority.

## Sort & filter

- **Sort** (`Ctrl+S`) opens the sort popover for the active list. Comparators
  include due date, priority, creation order, and **manual** order.
  - Manual order is read from `X-APPLE-SORT-ORDER`, the de-facto cross-client
    ordering key (Apple Reminders and friends). It syncs *with the task*, so a
    hand-arranged order follows you across devices. Tasks never manually
    ordered sort to the bottom in creation order.
- **Filter** (`Ctrl+F`) opens the filter popover with its search box focused —
  narrow the current list by text and attributes.

## The detail panel

`Ctrl+E` opens the detail panel for the selected task. Beyond summary and
status it exposes description, due/start dates, priority, percent-complete,
categories, URL, location, classification, and more (see the
[data model](/architecture/data-model#vtodo)).

### Raw iCal editor

If a task's source iCalendar can't be parsed, ete-sthetic keeps the original
text and marks the task **broken**. Rather than lose data, it offers a **raw
iCal editor** so you can fix the underlying item by hand — the raw content is
written back verbatim.

## Recurring tasks

Recurring tasks use a **regenerate-on-complete** model rather than expanding
occurrences as separate rows: completing a recurring task rolls its `DUE`/
`DTSTART` forward to the next occurrence of its `RRULE`. The recurrence logic
lives in [`services/rrule.ts`](/architecture/services). Use the
[recurrence editor](/guide/calendar#recurrence) to set or change the rule.

## Virtual folders

List names that contain the configured delimiter (default `::`) are rendered as
virtual folders in the sidebar. `Work::General`, `Work::MW_sleep_eeg`, and
`Work::itep` all appear under one collapsible **Work** folder, while a plain
list named `Work` stays at the top level. The folder is purely visual: there is
no `Work` collection on the server, no parent/child collection mapping, and no
migration. Every operation — sync, move, delete, rename — still uses the
collection's real UID and raw full name. Only the sidebar label becomes the leaf
after the first delimiter.

By default a trailing delimiter such as `Work::` becomes the **Main**
collection inside the **Work** folder, with subcollections listed beneath it.
Settings → Collections has a toggle that restores the legacy behaviour, where a
trailing delimiter stays an ordinary top-level list. The delimiter itself is
also configurable (for example `_`).

- Grouping is case-insensitive and one level only; `Work::A` and `work::B`
  share a folder, and `Work::Sub::Leaf` puts `Sub::Leaf` under `Work`.
- Names like `::General` (empty folder side before the delimiter) are treated
  as ordinary ungrouped lists.
- In **Main** mode, `Work::` is grouped as the first child under the **Work**
  folder, labelled **Main**. In **Legacy** mode it stays a standalone list.
- Folder rows can be expanded and collapsed; the state is saved per module in
  `localStorage` and defaults to expanded.
- In the compact sidebar (narrow width), folders are flattened so the strip
  stays readable.

The helper lives in [`services/collectionFolders.ts`](/architecture/services),
driven by the shared preferences in `services/collectionPreferences.ts`.

## Related

- [Keybindings reference](/reference/keybindings)
- [Sync model](/guide/sync) — how list-level syncing is scheduled
- [Search](/guide/search) — find tasks across every list at once
