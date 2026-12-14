## `packages/nsh/harness/Harness.tsx`

```tsx
import { SessionTrustPausedRowFixture } from "./fixtures/session-trust-paused-row";
  ["session-trust-paused-row", SessionTrustPausedRowFixture],
```

## `packages/nsh/reference/react/fixtures/index.ts`

```ts
import { SessionTrustPausedRowFixture } from "./session-trust-paused-row";
  ["session-trust-paused-row", SessionTrustPausedRowFixture],
```

## `packages/nsh/ui-units.json`

```json
    "components/chat/SessionTrustPausedRow.tsx": {
      "module": "src/ui/session-trust-paused-row.tsx",
      "exports": {
        "SessionTrustPausedRow": "SessionTrustPausedRow"
      }
    },
```

## `packages/nsh/src/ui/icons/names.json`

```json
  "alert",
```

## `packages/nsh/src/ui/icons/index.ts`

```ts
import icon_alert from "./alert.svg";
  "alert": icon_alert,
```

## `packages/nsh/DOCUMENTATION.md`

```md
| Session trust paused row | `packages/ui/src/components/chat/SessionTrustPausedRow.tsx` | `src/ui/session-trust-paused-row.tsx` | The host supplies the review action; the row does not grant trust. The browser's `title` becomes a native path tooltip. The shared native button has no mouse-down focus suppression. |
```

## Lifted props

- `resumeFolder?: (directory: string) => Promise<void>` replaces the callback returned by `@/components/projects/useOpenCodeTrustPause`. It receives the original path. Without a host callback, the row stays paused.
- `directoryName?: string` overrides the name for the host. The default applies the shared path normalization before taking the basename, preserving React's label for Windows drives, the root and an empty path.

## Needs from other units

- `src/ui/button.tsx` needs pointer-only focus suppression to preserve composer focus as React's `onMouseDown` does. The shared button still participates in keyboard navigation.

## Fixture behavior

The React fixture stubs the trust assessment at the network boundary and signals when the real trust hook requests a review. The NSH fixture signals when the host callback receives the matching path. Both fixtures include the Windows folder, drive root and empty path labels, and can render English or Arabic. Chromium paints the original path tooltip as browser chrome, so the native tooltip has a separate headless hover test.
