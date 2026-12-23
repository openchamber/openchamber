# Usage reports

## Ownership

This module owns Stats page presentation, calendar-range calculations and the
in-memory report cache. `lib/opencode/session-stats` owns report requests and
OpenCode project-ID resolution. The History section shows the server's saved
daily rollup (`packages/web/server/lib/usage-history`): this module owns how
it is grouped, priced and drawn.

## Invariants

- Range boundaries and chart buckets use the viewer's local calendar and the
  time zone sent with the request. A 7-day range includes today and the preceding
  6 days. The report's `to` boundary is exclusive; `all` leaves the start unset
  so OpenCode uses the oldest message. A custom range covers whole local days,
  both ends included: `from` is local midnight of its first day and `to` is
  local midnight after its last.
- The activity series fills inactive calendar days with zero steps because
  OpenCode supplies only active days. Missing days remain visible as gaps.
  Every bar carries a `from` and exclusive `to`: each day starts at its own
  local midnight (01:00 where DST skips midnight), adjacent bars share one
  boundary, and the first and last bars are clipped to the report's returned
  window, so a preset read at noon ends its last bar at noon. Token reads use
  that exact window.
- Cached reports belong to their runtime, viewer time zone, range and project
  directory; a custom range is identified by its dates, so two custom windows
  never share a report, and a time zone change reads the window again instead
  of serving one computed for the old zone. A read captures its time zone and
  report bounds together before the project lookup and uses that snapshot for
  both the request and its cache key, so a zone change mid-read cannot mix two
  zones into one report. Each entry records the zone it was read in. A result
  commits only to the key it starts under. Runtime reset clears entries and
  aborts outstanding reads so a previous runtime cannot repopulate the cache.
- Token totals are cached per runtime, time zone, project directory and exact
  bucket window, never per range name. Bars are built from the shown report and
  read with the zone recorded on its entry, so a zone change never serves
  tokens counted for another zone's days. Preset and custom ranges chart the
  same way. A bucket that has not loaded is shown as loading or failed, never
  as zero tokens; a failed bucket keeps any earlier tokens and its error until
  a retry replaces them. Token reads start only when Tokens is selected, run
  four at a time, resolve the project once per batch, and a new batch drops the
  reads still running for the previous chart. Leaving Tokens, changing the
  chart's range, project or zone, or leaving Stats cancels the running batch:
  finished buckets stay cached and unfinished ones load again next time. A
  refresh drops the tokens of its own runtime, zone and project once the new
  report has arrived, so bars and totals describe the same snapshot; other
  projects' bars and a batch running for another chart are left alone, and a
  failed refresh keeps the shown report's tokens. Skipped calendar dates (a
  zone that jumped over a day) produce no bar, never an empty window.
- The activity Y-axis is built only from loaded buckets and rounds up to whole
  steps or compact token magnitudes. Pending and failed buckets do not set the
  scale.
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
- History follows the page's range and project. Its days are the history's
  day keys compared with the viewer's local dates; an all-time range starts at
  the first saved day. The project filter asks OpenCode which project the
  selected folder belongs to, as the live report does, and shows the history
  row listing that OpenCode project; until that answer arrives, or when it
  fails, it matches the sidebar project's id. The Project grouping is hidden
  while one project is selected.
- Opening the page shows the saved history at once, then asks the server to
  sync and shows the saved rows again, also after a sync that failed for some
  projects, with the failure in the section's status line. A failed read keeps
  what is shown. A runtime switch drops the history and the open page reads
  it again from the new runtime; a run started for the old runtime stops at
  its next step. VS Code has no OpenChamber server and shows no History
  section. The History section stays on screen while the live report loads.
- The project grouping names `global` "Without a project" and `chats` "Chats";
  other keys take the sidebar project's label, else the folder name.
- Usage OpenCode recorded outside any model (compaction) is its own group in
  the provider and model groupings and part of its project in the project
  grouping.
- History cost is what OpenCode recorded. A model that recorded no cost but
  used tokens (subscriptions) gets an estimate at API prices, shown with `≈`
  and a hint, never added to the billed figure. The price is the provider's
  own catalog price, else (for non-local providers) the price every models.dev
  entry of the same model id agrees on; with no price or conflicting ones the
  tokens stay unpriced and the hint says how many. The chart draws cost with
  estimates when any exists, otherwise tokens.

## Decisions

### Why local providers skip the cross-provider fallback

Local providers (`LOCAL_PROVIDER_IDS` in `usageHistoryModel.ts`) often share
model ids with hosted entries in models.dev. Falling back to those hosted
prices would label free local tokens with an API estimate, so only the
provider's own catalog price is used for them. A local server under a custom
provider id is not recognized and still gets the fallback.

### Why estimates sit beside the billed cost and not in it

A subscription reports `cost: 0`, so a billed total alone says a month of work
was free. Adding an API-price figure into the same number would mix money
spent with money that was never charged. The page shows both, the estimate
marked, so each stays true.

### Why the History section fetches the whole history once

The saved rollup is small (one row per day, project and model), and the range
and grouping change often. Filtering on the client keeps range switches
instant; the server answers `from`/`to` for callers that want less.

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

### Why token bars read one bucket at a time

OpenCode's stats route returns tokens for the whole window and only steps for
each day, so there is no daily token series to read. Tokens mode therefore
asks for one stats result per chart bucket, with `tools: "none"`, four reads at
a time and a cache keyed by the exact bucket. A 7-day chart is seven reads; a
90-day chart is 90 reads in about 23 rounds; all time reads one bucket per
week. This keeps every bucket honest without a server change, at the cost of
more small requests. The cleaner alternative, tokens on OpenCode's daily
activity, needs a newer OpenCode route and is not available here.

### Why token bars load in place instead of behind a spinner

A 90-day token chart can take several rounds to fill. Hiding the chart until
every bucket returns made a normal wait look broken and a single failed bucket
erase the bars that had already loaded. Each bucket now fills when its answer
arrives, and a failure keeps a dashed slot with a retry, so partial data stays
readable and never becomes a zero.

### Why the activity chart has a Y-axis

The bars answer "which day was expensive", and a bare bar has no magnitude.
The axis rounds the tallest loaded bucket to five whole steps or compact token
labels such as 1亿, so the same geometry reads at every range and in both
metrics.

### Why a short tool list and compact phone model rows

Tool details keep the first 8 active rows from OpenCode's call-ranked result so
the page stays small. Phone model rows reserve text space for the model name;
the provider logo identifies the provider there.
