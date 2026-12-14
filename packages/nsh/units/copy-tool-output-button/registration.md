# copy-tool-output-button registration

## packages/nsh/harness/Harness.tsx

```tsx
import { CopyToolOutputButtonFixture } from "./fixtures/copy-tool-output-button";
```

```tsx
  ["copy-tool-output-button", CopyToolOutputButtonFixture],
```

## packages/nsh/reference/react/fixtures/index.ts

```ts
import { CopyToolOutputButtonFixture } from "./copy-tool-output-button";
```

```ts
  ["copy-tool-output-button", CopyToolOutputButtonFixture],
```

## packages/nsh/ui-units.json

```json
    "components/chat/message/parts/toolRow/CopyToolOutputButton.tsx": {
      "module": "src/ui/copy-tool-output-button.tsx",
      "exports": {
        "CopyToolOutputButton": "CopyToolOutputButton"
      }
    },
```

## packages/nsh/DOCUMENTATION.md (Units table row)

```md
| CopyToolOutputButton (`components/chat/message/parts/toolRow/CopyToolOutputButton.tsx`) | `src/ui/copy-tool-output-button.tsx` | `HoverTooltip` is the `rowTooltip` of `row-tooltip` on a view around the button (top, 6 pt). The copy goes through the lifted `copyTextToClipboard`, else NSH's `Clipboard.writeText` (`"failed"` is a failure); there is no `execCommand` fallback. `onPointerDown`'s stop is not needed: NSH gives a nested press to the innermost pressable. The React fixture stubs `navigator.clipboard` so one state's copy fails, to reach the failure toast. |
```

## Lifted props

- `copyTextToClipboard?: (text: string) => Promise<{ ok: boolean }>` — `copyTextToClipboard` of `lib/clipboard.ts` (not admitted; the wave asks the host owner to confirm the clipboard callback). Absent: NSH's own `Clipboard.writeText`.

## Needs from other units

- Host owner: confirm the clipboard callback and whether `"requested"` (platforms that do not report) counts as copied; this unit counts it as copied.
