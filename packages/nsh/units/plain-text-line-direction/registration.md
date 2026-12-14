## `packages/nsh/harness/Harness.tsx`

```tsx
import { PlainTextLineDirectionFixture } from "./fixtures/plain-text-line-direction";
  ["plain-text-line-direction", PlainTextLineDirectionFixture],
```

## `packages/nsh/reference/react/fixtures/index.ts`

```ts
import { PlainTextLineDirectionFixture } from "./plain-text-line-direction";
  ["plain-text-line-direction", PlainTextLineDirectionFixture],
```

## `packages/nsh/ui-units.json`

```json
    "components/chat/message/parts/plainTextLineDirection.tsx": {
      "module": "src/ui/plain-text-line-direction.tsx",
      "exports": {},
      "values": {
        "withLineDirectionMarks": "withLineDirectionMarks",
        "markPlainTextLineDirections": "markPlainTextLineDirections"
      },
      "hand": true
    },
```

## `packages/nsh/DOCUMENTATION.md`

```md
| Plain text line direction | `packages/ui/src/components/chat/message/parts/plainTextLineDirection.tsx` | `src/ui/plain-text-line-direction.tsx`: majority direction per logical line, with inline chips preserved | CSS-generated marks become paragraph metadata. The native caller sets `writingDirection` on each logical line so the marks stay out of selectable text. |
```

## Lifted props

None. `proseTextDirection` is already admitted. The citation chip import in React supplies a type; native inline chips are passed through as objects.

## Native caller

`withLineDirectionMarks(nodes, keyPrefix)` keeps the original chip objects, text segments and newline tokens in order. The keyed `LineDirectionMark` at the start of a marked line carries its direction. Use `splitMarkedPlainTextLines` to lay out the native paragraphs and omit the mark from their contents. An unmarked line has no direction override from this helper.

The React fixture applies the real generated markers inside plaintext paragraphs. Each native paragraph has one `Text` so text and chip attachments wrap together. Both fixtures tag each attachment by its actual position in the logical line. The native tests compare the projected lines and layout, including the left/right order of two chips on an unmarked RTL line. The fixture chips are inert; roles, focus, and activation belong to the units that supply the real chips.

The two `plainTextLineDirection.test.tsx` cases assert both direction ordering and unchanged text, and preserve the chip's object identity without letting its label affect the mark.
