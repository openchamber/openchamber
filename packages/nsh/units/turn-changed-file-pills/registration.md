# turn-changed-file-pills: registration

### packages/nsh/harness/Harness.tsx

```tsx
import { TurnChangedFilePillsFixture } from "./fixtures/turn-changed-file-pills";
```

```tsx
  ["turn-changed-file-pills", TurnChangedFilePillsFixture],
```

### packages/nsh/reference/react/fixtures/index.ts

```ts
import { TurnChangedFilePillsFixture } from "./turn-changed-file-pills";
```

```ts
  ["turn-changed-file-pills", TurnChangedFilePillsFixture],
```

### packages/nsh/ui-units.json

```json
    "components/chat/message/body/TurnChangedFilePills.tsx": {
      "module": "src/ui/turn-changed-file-pills.tsx",
      "exports": {
        "TurnChangedFilePills": "TurnChangedFilePills"
      }
    },
```

### packages/nsh/theme/derived.json

The same `tile-hover` entry `settings-cards` registers (`.oc-tile.oc-tile-hover:hover`); add it once, after `"tile-inset"`, then `node theme/codegen.mjs`:

```json
    "tile-hover": {
      "light": "color-mix(in srgb, var(--foreground) 7%, transparent)",
      "dark": "color-mix(in srgb, var(--foreground) 5.5%, transparent)"
    },
```

### packages/nsh/DOCUMENTATION.md (Units table row)

```md
| turn-changed-file-pills | `components/chat/message/body/TurnChangedFilePills.tsx` | `src/ui/turn-changed-file-pills.tsx` | Opening a file's turn diff (`useOpenTurnDiff` with `useEffectiveDirectory` and `useChatSessionSelection`) is the lifted `onOpenTurnDiff`. `.oc-tile` is `bg-oc-tile`; the chip's `.oc-tile-hover` is `group-hover:bg-tile-hover` from its button. The chip's `line-height: round(1.35em, 1px)` at 12 px is `leading-[16px]`. React's `title` is a `TooltipContent` with the path. `useKeepFocusedElementInView` is `ViewRef.reveal({ vertical: "nearest" })` on the toggle when the list collapses. Not ported: `hasTextSelectionInside` (an NSH press does not fire after a text drag). |
```

## Lifted props

| Prop | Stands for (packages/ui module) | Absent |
|---|---|---|
| `onOpenTurnDiff` | `useOpenTurnDiff()` called with `useEffectiveDirectory()` and `useChatSessionSelection().sessionId` (`components/chat/message/useOpenTurnDiff.ts`, `hooks/useEffectiveDirectory.ts`, `components/chat/chatColumnSession.ts`); receives `{ file, turnId }` (`turnId` absent on the latest turn, as React passes it) | the pill is a button that does nothing |

## Needs from other units

- `file-type-icon` (not written yet): used with React's props (`filePath`, `className` as `class`).
