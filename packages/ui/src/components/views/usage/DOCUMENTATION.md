# Usage reports

## Ownership

This module owns Stats page presentation, calendar-range calculations and the
in-memory report cache. `lib/opencode/session-stats` owns report requests and
OpenCode project-ID resolution.

## Invariants

- Range boundaries and chart buckets use the viewer's local calendar and the
  time zone sent with the request. A 7-day range includes today and the preceding
  6 days. The report's `to` boundary is exclusive; `all` leaves the start unset
  so OpenCode uses the oldest message. A custom range covers whole local days,
  both ends included: `from` is local midnight of its first day and `to` is
  local midnight after its last.
- The activity series fills inactive calendar days with zero steps because
  OpenCode supplies only active days. Missing days remain visible as gaps.
- Cached reports belong to their runtime, viewer time zone, range and project
  directory; a custom range is identified by its dates, so two custom windows
  never share a report, and a time zone change reads the window again instead
  of serving one computed for the old zone. A read captures its time zone and
  report bounds together before the project lookup and uses that snapshot for
  both the request and its cache key, so a zone change mid-read cannot mix two
  zones into one report. A result commits only to the key it starts under. Runtime reset clears entries and
  aborts outstanding reads so a previous runtime cannot repopulate the cache.
- A failed report refresh retains the last successful report and exposes the
  error. Project-ID lookup failure remains an error for that project; it never
  becomes an unfiltered report or an empty success. Tool-read failure likewise
  remains distinct from a successful zero-call result.
- `fetchedAt` records request start, so a read crossing midnight belongs to the
  earlier day. An expired Today report and its tools are dropped before the next
  read, so yesterday's totals cannot appear under Today even if that read fails.
  Replaced tool reads cannot overwrite the new day's tools.
- The report-loading layout effect removes expired Today data before paint.
  Its entry dependency also reloads the selection after a runtime reset.
- Once tool calls are requested, subsequent loaded reports and revisited cached
  reports load their tools for the rest of the app session. Tool requests use the
  loaded report's exact window and the zone it was read in, so their counts
  match its totals.
- The chosen range and the last applied custom dates live in a module store for
  the app session: leaving Stats and coming back shows the same chip and report,
  and Custom opens from the last applied dates after a preset was picked. A full
  reload starts again at 30 days.
- Token composition retains zero-valued segments to keep legend order stable;
  only the rendered bar omits them. Output includes reasoning as model production.
- Activity time runs left to right in every language because tooltip placement
  and keyboard navigation both measure from the left.

## Decisions

### Why cached snapshots and not automatic rolling refreshes

Reopening the page or returning to a filter reuses its app-session snapshot;
the report window and fetch time describe that snapshot. Refresh forces a new
read, and Today alone expires automatically because its label promises the
current local day.

### Why a custom range sends `to` and presets do not

A preset names a span ending now, so it leaves `to` to OpenCode and the read
ends at its own time. A custom range names fixed days that may end in the past;
without an explicit `to` its report would run on to the present.

### Why the context locale and not `getCurrentIntlLocale()`

Number and date formats take the locale from `useI18n()`, which re-renders the
page when the language changes. `getCurrentIntlLocale()` reads the store
outside React, so after a live switch the page kept formatting in the old
locale until it remounted.

### Why calendar days are formatted in UTC

Day keys (`YYYY-MM-DD`: chart bars, axis ends, a custom range's dates) are
dates, not instants, so they are shown as UTC midnight through a UTC
formatter. A local-midnight date formatted by a formatter built before a
system time zone change prints the previous day, and the React Compiler
caches anything read from the environment during render, so the page cannot
rely on rebuilding formatters when the zone changes.

### Why clock checks and not a timer aimed at midnight

Today checks the local date periodically and when the document becomes visible
so sleep and daylight-saving changes do not leave an expired report on screen.
Checks within the same day reuse the report without a network read.

### Why tool counts load on request

Counting tools makes OpenCode read every tool call in the report window.
Deferring that work keeps the initial report read smaller.

### Why weekly buckets and not unlimited daily bars

Ranges beyond 92 days group consecutive days into weeks so bars stay readable.
Today omits the activity chart, active days and streak because they collapse
to a single bar and values of 0 or 1.

### Why a short tool list and compact phone model rows

Tool details keep the first 8 active rows from OpenCode's call-ranked result so
the page stays small. Phone model rows reserve text space for the model name;
the provider logo identifies the provider there.
