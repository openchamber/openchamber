# composer-editor registration

## packages/nsh/harness/Harness.tsx

```tsx
import { ComposerEditorFixture } from "./fixtures/composer-editor";
```

```tsx
  ["composer-editor", ComposerEditorFixture],
```

## packages/nsh/reference/react/fixtures/index.ts

```ts
import { ComposerEditorFixture } from "./composer-editor";
```

```ts
  ["composer-editor", ComposerEditorFixture],
```

## packages/nsh/ui-units.json

```json
    "components/chat/composer/editor/ComposerEditor.tsx": {
      "module": "src/ui/composer-editor.tsx",
      "exports": {
        "ComposerEditor": "ComposerEditor"
      }
    },
```

## packages/nsh/DOCUMENTATION.md (Units table row)

```md
| ComposerEditor (`components/chat/composer/editor/ComposerEditor.tsx`) | `src/ui/composer-editor.tsx` | NSH's multiline `Input` (`nsh/base`) in place of CodeMirror, as `src/ui/composer` already does: selection, IME, caret, bidi and undo are the platform's, the language styling is `ComposerLanguage.read` (`openchamber-native`) through `composer/decorations.ts`. Exports the same names; `ComposerChange` has no `changes` (CodeMirror's `ChangeDesc`); `fromValueProp` is always `false`, since NSH reports only the user's edits; the selection in a change is the caret after the inserted text. A focused native input reports no keys, so `onKeyDown` hears the keys in `interceptKeys` (default Enter, Shift/Mod/Alt+Enter, Escape) through `keymap`, with a `ComposerKeyEvent` instead of a DOM event; an Enter the owner leaves unhandled inserts a line, as CodeMirror's keymap would. Up, Down and Tab reach `onKeyDown` only when listed, because a binding consumes them. `onKeyUp`, `spellCheck`, `boundSelector` / `boundGapPx`, `viewStore`, `dataChatInput`, `preserveDeferredEnterShift` and `scriptAwareWords` are not ported, nor is emptying the undo history on `historyRevision` (NSH's input has no such call). A paste is reported with `preventDefault`; unless prevented its text goes in as the user's edit. The handle is given through `ref` (a callback); `caretCoords` knows only the caret's current place and `getScrollDOM` returns `null`. The line cap uses the caret's height as the line height. |
```

## Lifted props

None. `ComposerLanguageContext` is a type import; the context's `mentionDismissal`, `missingAttachments`, `onChipOpen`, `sessionLinkChips` and `pendingAttachmentFilenames` are not drawn (NSH's chips come from `composer/decorations.ts`).

## Needs from other units

- None from landed units. If an owner needs Up/Down for suggestions or history, it lists them in `interceptKeys` while it has something for them (as `src/ui/composer/Composer.tsx` binds them only while `canRecall` or the list is open).
