## packages/nsh/harness/Harness.tsx

```tsx
import { BlockLineFixture } from "./fixtures/block-line";
  ["block-line", BlockLineFixture],
```

## packages/nsh/reference/react/fixtures/index.ts

```ts
import { BlockLineFixture } from "./block-line";
  ["block-line", BlockLineFixture],
```

## packages/nsh/ui-units.json

```json
    "components/chat/message/parts/BlockLine.tsx": {
      "module": "src/ui/block-line.tsx",
      "exports": {
        "BlockLine": "BlockLine",
        "BlockBody": "BlockBody"
      },
      "hand": true
    },
```

## packages/nsh/DOCUMENTATION.md

```md
| Block line and body | `packages/ui/src/components/chat/message/parts/BlockLine.tsx` | `src/ui/block-line.tsx`: re-exports the existing native strip, body and disclosure context from `tool-block-line` | DOM ancestor lookup is replaced by `BlockLineToggleContext`; a native disclosure provides its own toggle callback. |
```

## Lifted props

None. The nearest `BlockLineToggleContext.Provider` supplies the fallback toggle when `onToggle` is omitted. Without either, the strip consumes the press and leaves the disclosure state unchanged.

## Keyboard and accessibility

The strip is hidden from accessibility and has no tab stop. In the disclosure fixture, Tab reaches the named summary button. Enter, Space and pointer presses toggle that button's expanded state. The summary keeps focus when it toggles from the keyboard.
