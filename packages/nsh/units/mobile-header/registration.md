# mobile-header registration

The harness and the React fixture index already register `mobile-header` (it was the fixture of the header classes in `src/ui/mobile-header/mobile-header.ts`); the fixture now draws the whole `MobileHeader`, so those two files need no new lines.

## packages/nsh/ui-units.json

```json
    "apps/MobileHeader.tsx": {
      "module": "src/ui/mobile-header.tsx",
      "exports": {
        "MobileHeader": "MobileHeader"
      }
    },
```

## packages/nsh/DOCUMENTATION.md

```md
| Mobile header | `apps/MobileHeader.tsx` | `src/ui/mobile-header.tsx`: the phone and tablet chat header under the top safe area: the sessions button, the title button (run title, the trimmed live title, the cached global title, untitled or the draft label) that toggles the session switcher with its chevron turned, a spacer after a compact tablet title, the metadata button outside a run, the workspace button with the uncommitted-changes dot and its own name; the switcher and the metadata close each other, both close before the sessions or workspace handler runs and when the session or directory changes | `supports-[backdrop-filter]` picks `bg-background/80` with an 8 pt blur (Chromium supports the filter, so React draws that); `var(--oc-header-height)` is a fixed 56 pt; `touch-action: manipulation` has no NSH counterpart. The directory, live title, Git and run reads are props (`units/mobile-header/registration.md`) |
```

## Lifted props

| Prop | Stands for |
|---|---|
| `currentDirectory` | `useDirectoryStore((state) => state.currentDirectory)` (`@/stores/useDirectoryStore`). Used when the session UI store has no directory for the current session. Absent: none |
| `liveSessionTitle` | `useSessionSelector(currentSessionId, effectiveDirectory, (session) => session ? session.title?.trim() ?? "" : null)` (`@/sync/sync-context`, `sync/live-session-hooks.ts`): the trimmed title of the live record, `""` for a blank one, `null` when the directory has no record. Absent: `null`, so the cached global title or the untitled label shows |
| `hasUncommittedChanges` | `useIsGitRepo(effectiveDirectory) === true` and the directory's `status.isClean === false` in `useGitStore` (`@/stores/useGitStore`). Absent: `false`, no dot |
| `runTitle` | `useMultiRunTitle(runOverviewKey)` (`@/lib/multirun/useMultiRuns`). Absent: `null`, so an open run shows the session title as React does for a run it cannot name |
| `metadataProps` | Passed through to `MobileSessionMetadataButton`: that unit's own lifted props (`contextLimit`, `contextFill`, `usageGroups`, ...), which the header does not compute in React either. Absent: the button's defaults |
| `onSwitcherOpenChange` | `useSwitcherItems(open, ...)`'s `open`: told when the switcher opens or closes, so the importer reads the switcher's items only while it shows. Absent: none |
| `switcherProps` | Passed through to `MobileSessionSwitcher`: that unit's own lifted props (`items`, `isTabletLayout`, `anchorLeft`, `rowState`, `timeLabel`, `onShown`). Absent: the switcher's defaults (an empty list) |

## Needs from importers

`src/ui/mobile-app.tsx` passes only `onOpenSessions`, `onOpenWorkspace` and `compactTitle`. To draw what React draws it should also pass `currentDirectory`, `liveSessionTitle`, `hasUncommittedChanges` and `runTitle` as described above, and `switcherProps` (at least `items` and, on a tablet, `isTabletLayout` with `anchorLeft`) so the switcher lists sessions. Until then the header shows the cached global title (or untitled), never the Git dot, and an empty switcher.

## Needs from other units

- `mobile-session-switcher`: `anchorRef` is typed `unknown` and unused; the header passes its title's `ViewRef` signal so the switcher can measure the anchor itself instead of needing `anchorLeft`.

## Variants

Most of what the header reads is global (the selected session, the run, the Git status), so the fixture draws seven headers that differ only in what is per header: the live title (each React frame has its own sync runtime with its own child store, each NSH frame its own `liveSessionTitle`), `compactTitle`, width and direction. The `variant` URL parameter sets the global part in both fixtures: `draft` clears the selected session and opens the new-session draft, `changes` puts a dirty Git status on the directory (React's `useGitStore`, NSH's `hasUncommittedChanges`), `run` sets `runOverviewKey` to a run with no title.

The evidence files in `units/mobile-header/` (`react.*`, `nsh.*`, `macos.*`) were taken of the old classes fixture and must be read again.
