# Calendar

The calendar module (`CalendarView`) renders your VEVENT collections across
four zoom levels and handles the awkward parts of iCalendar — recurrence,
alarms, and conflicting edits.

## Views

| View  | Shows                                             |
| ----- | ------------------------------------------------- |
| Month | A month grid (`MonthGrid`) with event chips       |
| Week  | A time grid (`TimeGrid`) for the week             |
| Day   | The same time grid scoped to a single day         |
| Year  | A compact year overview (`YearGrid`)              |

The **calendar sidebar** (`CalendarSidebar`) lists your calendars and lets you
toggle visibility per calendar.

### Quick navigation

The title in the toolbar is split into separate clickable pieces:

- **Days** (e.g. `23–29` in week view) opens a compact month grid
  (`DayPickerPopover`) — page months and click any day to jump there without
  changing the current view.
- **Month** opens a 12-month grid (`MonthPickerPopover`); its header pages the
  year, so distant months are two clicks away.
- **Year** opens a 30-year grid (`YearPickerPopover`).

Month and year jumps keep the current day-of-month where it exists (clamped
for shorter months) and preserve the active view. A week that spans two
months shows both month names in the day segment and omits the separate
month piece.

### Virtual folders

Like task lists, calendars whose names contain the configured delimiter
(default `::`) are grouped into virtual folders in the sidebar (e.g.
`Work::Meetings` appears under **Work**). The folder is pure UI: visibility
toggles, locks, default-calendar selection, renames, deletes, and imports all
operate on the real calendar UID and raw full name. By default a trailing
delimiter (`Work::`) is shown as the **Main** child inside the **Work** folder;
Settings → Collections has a toggle that keeps it as a standalone list instead.
While the filter box has a value, folders are forced expanded so matches remain
visible. Subscriptions stay flat and are never grouped.

## Creating & editing events

- **Event composer** (`EventComposer`) — create or edit an event: title,
  times, all-day toggle, location, description, calendar, recurrence, and
  alarms.
- **Day popover** (`DayPopover`) — a quick look at everything on a given day.
- **Event popover** (`EventPopover`) — details and quick actions for a single
  event.

Arrow-key modifiers in the composer let you nudge times from the keyboard.

## Timezones

Timed events carry a **Timezone** field in the composer (type-ahead IANA
names like `Asia/Tokyo`; empty = floating local time, stored without a
zone). This is how you set travel times correctly: a flight leaving
Tokyo at 14:30 keeps `DTSTART;TZID=Asia/Tokyo` — the grid shows it
converted to your display zone, and the event popover appends the origin
zone in parentheses.

The zone fields take more than canonical names — the suggestion list
mixes, side by side: broad names (`Pacific Time`, `Central European
Time`), abbreviations (`PST`, `CET`, `JST`), cities that have no zone of
their own (`Seattle`, `Tromsø`, `Bangalore`) and fixed offsets
(`UTC+02:00`), each with its current offset (and abbreviation when
known). Selecting a row stores the canonical IANA zone.

A journey can **end in a different zone than it starts**: set **End
timezone** (empty = same as start) and the landing time is entered as
wall clock there — `DTSTART;TZID=Asia/Tokyo` +
`DTEND;TZID=Europe/Oslo`. The popover notes it as
"(Asia/Tokyo → Europe/Oslo)". Drags move the absolute instants and
leave both zones alone; a DTEND that merely mirrors the start's zone
follows start-zone changes, an explicit end zone does not.

- **Per-event zones** are stored as proper iCalendar `TZID` +
  `VTIMEZONE` pairs, so other clients (and other devices) see the same
  absolute instants. Events you edit in place keep their zone; dragging
  moves the absolute instant.
- **Display timezone** (Settings › Timezone) re-projects the whole grid
  — day buckets, labels, the now-line — into any zone, e.g. keep the
  calendar on home time while travelling. It's a local view setting and
  never touches stored data. Leave it empty to follow the system zone.
- Floating events (no zone) keep their wall time in every display zone —
  a 09:00 home event reads 09:00 wherever you view it from.
- Foreign events that reference an IANA zone without an embedded
  `VTIMEZONE` are resolved via a synthesized zone definition
  ([`services/vtimezone.ts`](/architecture/services)), so imports place
  correctly too.

## Recurrence

Recurring events use standard `RRULE` expansion — occurrences are computed
from the rule (see [`services/recurrence.ts`](/architecture/services)). When
you edit a recurring event, ete-sthetic asks for the **scope** via the
recurrence scope modal:

- **This event** — split off a single overridden occurrence.
- **This and following** — change from here forward.
- **All events** — change the whole series.

The scope-aware edit logic lives in
[`services/recurrence-edit.ts`](/architecture/services).

## Alarms

`VALARM` triggers are reduced to what the in-app scheduler needs and fire as
**desktop notifications** via the Tauri notification plugin
([`services/alarms.ts`](/architecture/services)):

- **Relative** triggers fire a signed offset before/after `DTSTART` or
  `DTEND`.
- **Absolute** triggers fire at a fixed instant.
- `DISPLAY` and `AUDIO` actions notify; `EMAIL` alarms are preserved but never
  fire (there is no mail transport).

The composer's **Reminders** section adds and removes reminders on any event,
recurring or not: pick a preset offset (at start, 5/10/15/30 min, 1/2 h, 1
day, 1 week before) or `Custom…` for any other offset, with several reminders
per event. A reminder is written as a start-relative `DISPLAY` VALARM so it
syncs to other clients (Tasks.org, DAVx5, …). Saving always rewrites the
alarms from the rows, so a drag-resize or field edit keeps them. Imported
alarms the editor can't express (absolute, `RELATED=END`, `EMAIL`) are hidden
from the list but carried through unchanged rather than dropped. When you
split a recurring series (edit/delete *this* or *this-and-following*), the
new detached event / series inherits the original's alarms.

## Conflict resolution

If an event changes on the server while you're editing it, the **conflict
modal** (`ConflictModal`) surfaces the divergence so you can resolve it
deliberately instead of silently clobbering the remote copy.

## Importing events

ete-sthetic can bring events in from `.ics` sources:

- **Import `.ics`** (`ImportIcsModal`) — import events from a file. `.ics`
  files can also be opened with the app directly.
- **Paste `.ics`** (`PasteIcsModal`) — paste raw iCalendar text.
- **ICS subscriptions** — subscribe to a remote read-only `.ics` URL
  (`services/icsSubscriptions.ts`). Subscribed calendars are cached
  (`icsSubscriptionSnapshot.ts`) and refreshed in the background; their events
  render alongside your own.

## Overlays

Two derived layers can appear on the calendar without living in an EteSync
collection:

- **Birthdays** — `BDAY` values from your [contacts](/guide/contacts) are
  projected onto the calendar (`services/birthdays.ts`).
- **Weather** — a native forecast layer plus an optional external panel.
  - **Native source** — choose Open-Meteo (free, no key) or a **Custom JSON**
    endpoint. Custom JSON needs a native latitude/longitude so placeholders
    in the URL can be expanded; it is not a location-free embed. Custom URLs
    may contain placeholders: `{lat}`, `{lon}`, `{label}`, `{units}`
    (`celsius`/`fahrenheit`), `{theme}` (`light`/`dark`), and `{day}`
    (default `YYYY-MM-DD`). Only `http://`/`https://` templates are accepted;
    invalid or non-HTTP(S) templates are rejected. The expected response is:
    `{daily:[{date, tempMin, tempMax, code}], hourly:[{time, temp, code}]}`
    (aliases `dayKey` and `key` also work). Hourly rows may also include
    `precip` (or `precipitation`) and `wind` (or `windspeed` / `windSpeed`);
    both are optional and shown beside temperature when present. Dates must be
    real calendar days, temperatures and WMO codes must be numbers (no
    string/null coercion), and codes must be integers in `0..99`. Hourly
    stamps accept both `YYYY-MM-DDTHH:MM` and `YYYY-MM-DD@HH`.
  - **External panel** — configure an embedded iframe shown as a tab in the
    weather details popover. Select **Yr.no table** and paste a Yr place URL
    or ID (e.g. `1-72837`); the app builds the official embed URL and a link
    to the full forecast in the user's language. Select **Custom URL** to
    embed a safe `http(s)` page. With a native location set, placeholders are
    expanded as with the custom JSON source. Without a native location the
    URL must be a complete static `http(s)` address — unresolved
    `{placeholders}` are rejected. Invalid configuration shows a hint instead
    of an iframe, and embeds run with a restrictive sandbox. The panel is
    intentionally passive — no MET Locationforecast integration is included.
  - **Hourly weather in grid** — when enabled, day/week views show a compact
    weather block beside each hour that has forecast data: icon, temperature,
    and precipitation/wind speed when the source provides them (single-day
    view also shows the condition label and units). Clicking a weather block
    widens the strip for every day so the condition and units are visible;
    clicking again collapses it. Events are indented past this block so the
    forecast stays readable, and the separate four-sample weather strip is
    hidden while the hourly grid is on. The same toggle applies subtle
    color-mix tints per weather condition (clear, partly cloudy, cloud, fog,
    rain, snow, thunder) layered over the existing event-heatmap cells in
    Month view and the day-header cells in day/week/3-day views. Uses the
    native forecast only.
  - **Stored history** — off by default. Enable **Store weather history** in
    Settings → Calendar → Weather to merge fetched daily and hourly forecasts
    into a local IndexedDB archive keyed by location, units, and provider.
    Scrolling to days outside the live forecast window reads the archive, and
    Open-Meteo days older than the ~92-day forecast horizon are backfilled from
    the historical archive API (which lags real time by about five days).
    Custom JSON sources only accumulate what their endpoint returns.
  - **Click for details** — clicking a month-cell weather label or a
    weather-strip chip opens a `WeatherDetailPopover` with that day's hourly
    breakdown plus the configured external panel. Right-clicking an hourly
    weather block in a day/week column opens a small menu with **Hourly grid**
    and the configured external panel (Yr.no or custom). The popover tracks
    live theme changes so the Yr iframe stays in the correct light/dark mode
    while open. When both native data and an external panel are configured,
    the popover shows two tabs; if only an external panel is configured, it
    opens directly on that panel.
  - **Weather icon in top bar** — off by default. When enabled, adds a
    compact toolbar button (visible whenever a native location or valid
    external panel is configured) that opens the weather details popover for
    the selected day. The forecast is already visible in the calendar, so the
    extra button is opt-in.

## Related

- [Data model › VEVENT](/architecture/data-model#vevent)
- [Contacts](/guide/contacts) — source of birthday overlays
- [Keybindings](/reference/keybindings)
