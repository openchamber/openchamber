# Docker setup notice

## packages/nsh/harness/Harness.tsx

```tsx
import { DockerSetupNoticeFixture } from "./fixtures/docker-setup-notice";
  ["docker-setup-notice", DockerSetupNoticeFixture],
```

## packages/nsh/reference/react/fixtures/index.ts

```ts
import { DockerSetupNoticeFixture } from "./docker-setup-notice";
  ["docker-setup-notice", DockerSetupNoticeFixture],
```

## packages/nsh/ui-units.json

```json
    "components/session/spaces/DockerSetupNotice.tsx": {
      "module": "src/ui/docker-setup-notice.tsx",
      "exports": {
        "DockerSetupNotice": "DockerSetupNotice"
      }
    },
```

## packages/nsh/DOCUMENTATION.md

```md
| Docker setup notice | `packages/ui/src/components/session/spaces/DockerSetupNotice.tsx` | `src/ui/docker-setup-notice.tsx`: remedies, memory warnings, setup jobs, copy feedback, disclosure, and guide and recheck buttons | Docker setup requests and refusal formatting are supplied by the caller. Native live regions and a native tooltip replace the web status role and browser `title` hint. |
```

## Lifted props

| Prop | React owner | Result and fallback |
|---|---|---|
| `startDockerSetup` | `@/lib/spaces/spaces-api` and `./spaceFailureText` | Resolves to `{ job }` or `{ refusal }`. The refusal getter supplies the text in the active locale after applying `failureOfError` and `spaceFailureText` at the host boundary. Without an adapter, the start returns a null job. |
| `readDockerSetupJob` | `@/lib/spaces/spaces-api` | Returns the latest job or `null`, with an abort signal for an outstanding poll. A null result, failed read, or absent adapter ends polling and requests a place recheck. |
| `copyTextToClipboard` | `@/lib/clipboard` | Returns the clipboard result's `ok` flag. The default is NSH's clipboard. |
| `openExternalUrl` | `@/lib/url` | Opens a fixed guide URL. The default is NSH's system URL opener. |

## Verification

The static matrix uses the Arabic catalog. It exercises both layout directions and keeps commands and log output left to right. The pending start, refusal, copy confirmation, and expanded details are reached through `interactions.json`, starting from their initial states in both fixtures. The headless tests also exercise polling success and failure, copy failure, and the copy timer. No React test file names `DockerSetupNotice`.

All controls are buttons. Enter and Space activate the focused control. Tab follows the rendered order: copy, details, start or guide, then Check again. Disabled starts are skipped. Toggling details keeps focus on Show details. When a job starts running, its status replaces the action row. Escape has no disclosure action. The browser's `title` bubble is outside the reference page; NSH uses an in-window tooltip and the same accessible name.

## Needs from other units

`ScrollableOverlay` currently has no direction or horizontal-axis prop. The notice sets LTR on the command and output wrappers and nests the existing horizontal `OverlayScroll` for the command. No new icon or theme token is needed.
