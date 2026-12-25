# document-symbols-panel registration

## packages/nsh/harness/Harness.tsx

```tsx
import { DocumentSymbolsPanelFixture } from "./fixtures/document-symbols-panel";
```

```tsx
  ["document-symbols-panel", DocumentSymbolsPanelFixture],
```

## packages/nsh/reference/react/fixtures/index.ts

```ts
import { DocumentSymbolsPanelFixture } from "./document-symbols-panel";
```

```ts
  ["document-symbols-panel", DocumentSymbolsPanelFixture],
```

## packages/nsh/ui-units.json

```json
    "components/views/DocumentSymbolsPanel.tsx": {
      "module": "src/ui/document-symbols-panel.tsx",
      "exports": {
        "DocumentSymbolsPanel": "DocumentSymbolsPanel"
      }
    },
```

## packages/nsh/src/ui/icons/names.json

```json
  "box-3",
  "braces",
```

```json
  "folder-3",
```

## packages/nsh/src/ui/icons/index.ts

Written by `node tools/icons.mjs` from `names.json`; the SVG files are committed.

```ts
import icon_box_3 from "./box-3.svg";
import icon_braces from "./braces.svg";
import icon_folder_3 from "./folder-3.svg";
```

```ts
  "box-3": icon_box_3,
  "braces": icon_braces,
  "folder-3": icon_folder_3,
```

## packages/nsh/DOCUMENTATION.md

```md
| DocumentSymbolsPanel | `components/views/DocumentSymbolsPanel.tsx` | `src/ui/document-symbols-panel.tsx`: name filter, kind icons, depth and line numbers, two empty messages, keyboard and pointer selection, Escape and editor refocus | The source editor supplies symbols and jumps. The panel closes itself on a press outside, except on the views `toggles` names. The shared `Command` still needs input tagging, separate accessibility names and layout overrides. |
```

## Lifted props

| Prop | Stands for |
|---|---|
| `symbols?: DocumentSymbol[]` (default `[]`) | `readDocumentSymbols(viewRef.current.state)` from `lib/codemirror/documentSymbols`. `src/ui/code-mirror-editor/file-symbols.ts` runs the same function over an `EditorState` without a view; `render-file-source-editor.tsx` loads it with a dynamic import when the panel opens. `null` means still reading and shows no message. Without a snapshot the panel shows the same empty message as a null editor or a file without symbols. |
| `onSelectSymbol?: (symbol) => void` | `view.dispatch` of `EditorSelection.cursor(symbol.from)` and `EditorView.scrollIntoView(symbol.from, { y: "center" })` (`@codemirror/state`, `@codemirror/view`) |
| `onFocusEditor?: () => void` | `view.focus()` after the panel closes |

The host handles outside dismissal. It sets `open` to `false` without calling `onFocusEditor`, and exempts the toggle from outside dismissal so the toggle can change `open` once. The harness exercises this boundary with a controlled frame. The React fixture uses the real document-level pointer listener and CodeMirror focus.

## React coverage

There are no direct React panel tests. The declaration, heading and no-parser cases from `packages/ui/src/lib/codemirror/documentSymbols.test.ts` drive the real panel in the React fixture. The NSH tests assert source order, exact symbol names and line numbers, depth in both directions, and the empty message. Selection assertions check the full symbol including the source offset.

The interaction plan covers the search field and the enabled options. The search takes focus on opening and is the panel's only Tab stop. The visible option name includes its line number. Hover and navigation change the active option; choosing it dispatches the jump, closes and returns focus to the editor. Enter with no options has no effect; Escape closes even with a query. The French interaction switches the active catalog before typing.

## Needs from other units

- `command` (`src/ui/command.tsx`): expose `${testID}-input` on the actual search field for layout and interaction replay. The headless test locates it by its translated accessible name within the command.
- `command`: expose the search field as an expanded combobox, report the highlighted option as selected, and support a separate listbox name. React's input is named by `filesView.symbols.placeholder`; cmdk names the listbox `Suggestions` by default.
- `command`: allow the item class to set `px-2 py-1 typography-meta`, radius 8px and the React highlight color. The shared item content currently uses `py-1.5` and radius 9px.
- `command`: allow an empty element or class override so the empty text can use `px-3 py-4 typography-meta text-muted-foreground` with start alignment. The shared empty slot is centered, foreground and uses `py-6`.
