# prompt-history-search-panel registration

### packages/nsh/harness/Harness.tsx

```tsx
import { PromptHistorySearchPanelFixture } from "./fixtures/prompt-history-search-panel";
  ["prompt-history-search-panel", PromptHistorySearchPanelFixture],
```

### packages/nsh/reference/react/fixtures/index.ts

```ts
import { PromptHistorySearchPanelFixture } from "./prompt-history-search-panel";
  ["prompt-history-search-panel", PromptHistorySearchPanelFixture],
```

### packages/nsh/ui-units.json

```json
    "components/chat/composer/ui/PromptHistorySearchPanel.tsx": {
      "module": "src/ui/prompt-history-search-panel.tsx",
      "exports": {
        "PromptHistorySearchPanel": "PromptHistorySearchPanel"
      }
    },
```

### packages/nsh/src/ui/icons/names.json

```json
  "file",
```

### packages/nsh/src/ui/icons/index.ts

Written by `node tools/icons.mjs`; `src/ui/icons/file.svg` is committed.

```ts
import icon_file from "./file.svg";
  "file": icon_file,
```

### packages/nsh/DOCUMENTATION.md

```md
| Prompt history search panel | `chat/composer/ui/PromptHistorySearchPanel.tsx` | `src/ui/prompt-history-search-panel.tsx`: the floating search over remembered prompts: the focused combo box with the seeded query selected, the rows newest last with up to 500 characters on two lines and their attachment count, the newest match highlighted and revealed, Up/Down, Ctrl or Cmd with Up/Down and Ctrl+P/N stepping without wrapping (Shift, Alt, Ctrl+Shift, Home, End, Ctrl+J/K pass through), Enter loading the highlighted prompt, each new open request stepping older, a query or a new history going back to the newest match, the empty and no-match states, Escape and the close button dismissing, focus leaving closing with blur, the hint at window widths of 640 pt and up, the panel capped by the anchor's clearance | `useMobileAutocompleteMaxHeight` measures the DOM: `anchorClearance` lifted; NSH views do not take focus on a press, so React's mousedown guard has no counterpart; the row ids for `aria-activedescendant` are view refs (`accessibilityActiveDescendant`); IME composition keystrokes do not reach `keymap` |
```

## Lifted props

- `anchorClearance` stands for what `useMobileAutocompleteMaxHeight(panelRef, true, 412, 0)` measures: the distance from the top of the chat area (or the visual viewport, whichever is lower) to the panel's anchor. Given React's measurement, the unit runs the hook's own arithmetic (8 pt boundary, the 400 + 12 threshold, minimum 0) and then subtracts the 12 pt gap, so the cap equals React's. Absent: no `main` around it in React, the 400 pt cap.

## Needs from other units

- `composer-floating-panel`: `ComposerFloatingPanel` with React's props (`header`, `children`, `role`, `ariaLabel`, `maxHeight`) and a `testID` on the glass panel.
