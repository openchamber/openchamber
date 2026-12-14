# satellite-projects registration

## packages/nsh/harness/Harness.tsx

```
import { SatelliteProjectsFixture } from "./fixtures/satellite-projects";
  ["satellite-projects", SatelliteProjectsFixture],
```

## packages/nsh/reference/react/fixtures/index.ts

```
import { SatelliteProjectsFixture } from "./satellite-projects";
  ["satellite-projects", SatelliteProjectsFixture],
```

## packages/nsh/ui-units.json

```json
    "components/sections/machines/SatelliteProjects.tsx": {
      "module": "src/ui/satellite-projects.tsx",
      "exports": {
        "SatelliteProjects": "SatelliteProjects"
      }
    },
```

## packages/nsh/DOCUMENTATION.md

```md
| Satellite projects | `sections/machines/SatelliteProjects.tsx`, `satellite-readiness.ts` (shared) | `src/ui/satellite-projects.tsx` on the ported button, toast and `settings-info-hint`: one row per project identity, the state badge (stale after an hour), changed files, sign-in with the machine's tab, git's error, refused files, Stop keeping with the runtime guard | `satelliteTone`'s `[var(--token)]` classes become the token classes at run time. `title` tooltips on truncated texts have no NSH counterpart. A refused file's `<bdi>` isolation of the path is not reproduced: the path and message are one text. `whitespace-pre-wrap` on the error is NSH's default wrapping |
```

## Lifted props

- `unbindSatelliteProject?: (id, identity) => Promise<{ satellite }>` — `lib/locations/nodes-api.ts` (not admitted). Absent: Stop keeping does nothing.
- `machineRequestErrorText?: (failure: Error) => { text, diagnostic? }` — `./machine-error.ts` (not admitted). Absent: the toast says "Couldn't complete the machine request."
- `browserCanOpen?: (url) => boolean` — `./machine-row-text.ts` with `location.hostname` (not admitted, and NSH has no location). Absent: no "Open in a new tab".
- `openExternalUrl?: (url) => void` — `lib/url.ts` (not admitted). Absent: NSH's `openUrl`.

## Needs from other units

- `settings-info-hint` (`src/ui/settings-info-hint.tsx`, not written yet): `SettingsInfoHint` with its text as `children`, as React.

The fixtures share the machine data and model successful unbinding as a server response marking the requested identity as removing. The React fixture serves that result through the real DELETE path. Both fixtures also cover link-local sign-in without an open-tab button, an unreachable machine with a pending removal, and a rejected removal.
