# Background shells strip

## packages/nsh/harness/Harness.tsx

```tsx
import { BackgroundShellsStripFixture } from "./fixtures/background-shells-strip";
  ["background-shells-strip", BackgroundShellsStripFixture],
```

## packages/nsh/reference/react/fixtures/index.ts

```ts
import { BackgroundShellsStripFixture } from "./background-shells-strip";
  ["background-shells-strip", BackgroundShellsStripFixture],
```

## packages/nsh/ui-units.json

```json
    "components/chat/BackgroundShellsStrip.tsx": {
      "module": "src/ui/background-shells-strip.tsx",
      "exports": {
        "BackgroundShellsStrip": "BackgroundShellsStrip"
      }
    },
```

## packages/nsh/DOCUMENTATION.md

```markdown
| Background shells strip | `packages/ui/src/components/chat/BackgroundShellsStrip.tsx` | `src/ui/background-shells-strip.tsx`: elapsed shell and image rows, disclosure, tooltips, and grouped shell stops with retry | The host supplies live jobs and the stop adapter. NSH has no cancellable mouse-down event, so pointer focus follows the host. A native tooltip replaces the elapsed text's HTML `title`. |
```

## Lifted props

| Prop | React module | Host contract |
|---|---|---|
| `shells` | `@/sync/background-shells` | Running background shells for the session and its descendants, in display order. Defaults to empty. Replace the list when OpenCode reports an end. |
| `images` | `@/sync/background-images` | Running image jobs for the session and its descendants, in display order. Defaults to empty. |
| `foregroundStoppingIds` | `./message/parts/foregroundShellStop` | Current set of shells the chat row is stopping. Defaults to empty. |
| `stopBackgroundShells` | `@/lib/opencode/client` | One call per owning session, using the existing request shape. Reject to re-enable that session's controls and show the error toast. If absent, Stop controls are disabled. |
| `now` | `@/hooks/useDurationTicker` | Optional clock snapshot in milliseconds. By default, visible rows use the native shared second clock. |

`defaultExpanded` seeds the initial disclosure state. It defaults to collapsed. The React fixture opens initial expanded cases through their real disclosure buttons. The fixtures use future timestamps for stable layout captures and a separate live-clock test for elapsed time.

## Needs from other units

The landed `Button` does not expose an expanded state, controlled-content reference, or tooltip prop. The strip uses it for Stop and Stop all and uses a native press target for the disclosure. Command details use a hover card so the pointer can scroll long commands inside it.
