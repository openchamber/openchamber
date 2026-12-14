# TerminalTabsSheet registration

## packages/nsh/harness/Harness.tsx

```tsx
import { TerminalTabsSheetFixture } from "./fixtures/terminal-tabs-sheet";
  ["terminal-tabs-sheet", TerminalTabsSheetFixture],
```

## packages/nsh/reference/react/fixtures/index.ts

```ts
import { TerminalTabsSheetFixture } from "./terminal-tabs-sheet";
  ["terminal-tabs-sheet", TerminalTabsSheetFixture],
```

## packages/nsh/ui-units.json

```json
    "components/terminal/TerminalTabsSheet.tsx": {
      "module": "src/ui/terminal-tabs-sheet.tsx",
      "exports": {
        "TerminalTabsSheet": "TerminalTabsSheet"
      }
    },
```

## packages/nsh/src/ui/icons/names.json

```json
  "edit",
  "terminal",
```

## packages/nsh/src/ui/icons/index.ts

```ts
import icon_edit from "./edit.svg";
import icon_terminal from "./terminal.svg";
  "edit": icon_edit,
  "terminal": icon_terminal,
```

## packages/nsh/DOCUMENTATION.md

```markdown
| TerminalTabsSheet | `packages/ui/src/components/terminal/TerminalTabsSheet.tsx` | `src/ui/terminal-tabs-sheet.tsx` | The trigger reports a generic popup because NSH has no dialog-specific `hasPopup` value. The tab icon is a render function so the trigger and the row can mount separate native views. The shared sheet owns focus traversal and motion. |
```

## Lifted props

None. The React component already receives its tab icons and actions from its caller.

## Needs from other units

- `MobileSheetRow` (landed in this change): `labelDirection="auto"` gives the row's label its own natural direction, as React's `<span dir="auto">` around each tab label; the trigger's label takes `writingDirection: "auto"` the same way. It still needs the keyboard-visible focus fill on its button.
- `MobileOverlayPanel`'s scroll content is padded `px-2`, as React's panel content (8 px each side in both directions): React's overlay scrollbar reserves no space and sits at `right: 0` in RTL too (`components/ui/OverlayScrollbar.tsx`), so the intake's "physical gutter" note does not apply. The panel's earlier `pl-2 pr-[14px]` (from its port, `a92995d875`) was 6 px narrower than React on the right in every sheet. It still needs the keyboard-visible focus fill on its header close button. It owns keyboard dismissal, focus traversal and the entrance animation.

## Behavior and fixture notes

- React keeps `aria-expanded` true when the trigger is pressed with no tabs. The sheet stays hidden because its open condition also requires a tab. Closing the last tab reaches the same state.
- `touch-manipulation` controls browser touch gestures. The native press control handles a tap directly.
- The React fixture opens the base sheet through the real trigger and tags the rendered portal. Each interaction starts from a fresh fixture; where it needs a different frame, it dismisses the base sheet first. The open fallback and narrow sheets are `terminal-tabs-sheet-fallback-open` and `terminal-tabs-sheet-narrow-open` in `interactions.json` (dismiss the base sheet, press that frame's trigger, wait for its first row); the React tagger names whichever trigger is expanded, so both sides get the same row ids.
- There are no React tests beside `TerminalTabsSheet.tsx`, and no loading, error or disabled state in this component.
