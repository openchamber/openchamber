# Update UI

## Ownership

This module owns update notifications, compatibility recovery, and the release-note presentation shared by Settings > About and the update dialog. The server owns upgrade availability and installation. Runtime transport and desktop readiness belong to the adjacent runtime and OpenCode libraries.

## Invariants

- Compatibility checks leave the application mounted while pending or disabled. Only confirmed incompatibility replaces it; failed reads leave connection recovery in charge and preserve any known incompatibility.
- A runtime switch during native preflight invalidates the old check before it can request the new endpoint. A `null` result means the desktop shell already confirms compatibility for its managed OpenCode.
- When Check again finds a supported OpenCode, it restarts OpenCode only on the server whose version it read. A server switch while the check runs cancels the restart.
- The VS Code root asks the gate to recheck when its extension host reports a connection change. An external server that comes back at an unsupported version must show the version requirement even when the configured address stays the same.
- Recovery removes the initial HTML loading overlay because the application cannot finish initializing against OpenCode v1.
- An OpenCode 2.x below the minimum needs update guidance. The recovery screen shows the binary path so users with several installations can identify the one in use.
- Recovery offers a way to another server where the runtime has one: the desktop shell's host switcher, and the Capacitor app's Use another server. The phone connects to its last server again at launch, so without that button a server with an unsupported OpenCode holds the phone on this page.
- Update availability and installation support are independent. External runtimes still receive announcements even when the host cannot upgrade their CLI.
- Disabling OpenCode update notifications takes precedence over deduplication and dismisses the active announcement before dedup state changes.
- Closing or swiping an update announcement skips that version. Starting an upgrade or programmatically removing an announcement does not record a user dismissal, although Sonner calls `onDismiss` for both, so only a version still on offer counts as skipped; mobile dismissal checks that the same update is still available.
- Update event versions are trimmed strings because downstream deduplication compares literal versions. Callers pass normalized versions to the decision helpers.
- A failed upgrade-status read throws so callers cannot mistake it for an authoritative absence of updates.
- Settings > About reads the installed version on its own (`GET /api/opencode/version`), because the upgrade status also waits for the npm registry. A 200 without a version is a failed read too: the server answers that when OpenCode stalls halfway. A failed read is retried a few times; the row shows a spinner until then and "unknown" only after the last attempt.
- A status with `available: null` and an explicit `latestVersion: null` is the server route's answer to a failed registry lookup: the installed version is still shown, and the update announcement retries on the same schedule as a failed read. Any other successful status ends the retries, including the VS Code bridge's settled answers (no managed OpenCode, or its own registry error, which omits `latestVersion`).
- Release-note responses use `YYYY-MM-DD` dates, newest-first releases, and non-empty groups in changelog order with Markdown bullets. Unavailable notes return `null`; an empty list means the changelog has no notes for the requested range.
- The Markdown parser accepts the group headings emitted by `packages/web/server/lib/changelog/update-notes.js`. Other formats, including arbitrary GitHub updater notes, remain unparsed.
- `presentation.ts` validates the optional drawing and highlight icons during release preparation and again on receipt. The first three bold bullets in group order appear above the collapsible groups. Render only validated geometry with theme colors. Missing or invalid artwork leaves the prose available.
- Release-note links open in the external browser on desktop as well as web.

## Decisions

### Why pure toast decisions and not effect-driven helpers

Decision helpers accept explicit inputs so they can be tested without a DOM, storage, or React. React callers own storage writes, toast creation, and event listeners; the helper exports are internal testing boundaries rather than a stable consumer API.

### Why prefetch compatibility and not wait for the gate

The compatibility check starts alongside authentication so the gate can use its result immediately on mount. A read that fails before sign-in is retried when the gate consumes it.

### Why update through the connected transport and not a direct host URL

Outdated-server recovery uses the server's update route over the existing transport so relay and tunnel hosts remain reachable. Servers that cannot update themselves receive manual command guidance.
