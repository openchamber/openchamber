## `packages/nsh/harness/Harness.tsx`

```tsx
import { CodeSelectionCommentFixture } from "./fixtures/use-code-selection-comment";
  ["use-code-selection-comment", CodeSelectionCommentFixture],
```

## `packages/nsh/reference/react/fixtures/index.ts`

```tsx
import { CodeSelectionCommentFixture } from "./use-code-selection-comment";
  ["use-code-selection-comment", CodeSelectionCommentFixture],
```

## `packages/nsh/ui-units.json`

```json
    "components/comments/useCodeSelectionComment.tsx": {
      "module": "src/ui/use-code-selection-comment.tsx",
      "exports": {},
      "values": {
        "useCodeSelectionComment": "useCodeSelectionComment"
      },
      "hand": true
    },
```

## `packages/nsh/DOCUMENTATION.md`

```markdown
| Code selection comment hook | `comments/useCodeSelectionComment.tsx` | `src/ui/use-code-selection-comment.tsx`: forwards the native selection controller and editor extension, and remounts the menu when the scope changes | The browser CodeMirror plugin, pointer tracking and range measurement belong to the editor host. The menu, its editing controls and draft actions come from the separate menu port. |
```

## Lifted props

- `comments` supplies the result of `components/comments/codeSelectionComments.ts`. The editor host owns one controller per editor, supplies the current quote and its anchor, and handles selection changes, scroll, and outside presses. It may expose its editor binding as `comments.extension`. The hook returns that binding unchanged. With no controller, the menu is empty and the extension is `undefined`.
- `menuProps` forwards the menu port's optional props. The fixture uses `target` from `hooks/useComposerAddress.ts` and `hooks/useEffectiveDirectory.ts`, `addDraft` from `stores/useInlineCommentDraftStore.ts`, and `focusChatInput` from `components/chat/composer/editor/dom.ts`. Their defaults belong to the menu.

## Needs from other units

- `code-selection-comment-menu` receives `filePath` and the structural `CodeSelectionComments` contract exported by this hook. The native menu attaches to the controller on mount and on path changes, unsubscribes on cleanup, and reads `getSnapshot()` reactively. `setMenu` receives a native `ViewRef`. The snapshot supplies the original file and quote, the live anchor, comment mode and optional highlight rectangles.
- The fixture uses the menu's `testID` prefix for the painted pill or field, plus `-comment`, `-input`, `-attach`, `-cancel` and `-suggestion`. Initial open mode comes from the attached controller snapshot. `initialText` seeds the fixture's written and refused states at mount; the React fixture seeds them by typing into the real field. The popup and field ports own mobile placement, disabled states, focus, shortcuts, hover and the suggestion picker.
- The native editor host supplies the exact selected text, line numbers and updated geometry. Tests exercise those values at the hook boundary and check the draft payload after the menu saves. CodeMirror offset-to-line calculation, relocation on document changes and DOM hit testing run in the React fixture only. Working from native selection ranges in the live file editor belongs to the editor host.
- The scrollbar interaction targets the thumb on both hosts. Chromium's thumb test ID includes its transparent hit border; the native thumb test ID measures its fill, as with `overlay-scrollbar`.
