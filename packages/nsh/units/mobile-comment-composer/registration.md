# mobile-comment-composer registration

## packages/nsh/harness/Harness.tsx

```tsx
import { MobileCommentComposerFixture } from "./fixtures/mobile-comment-composer";
```

```tsx
  ["mobile-comment-composer", MobileCommentComposerFixture],
```

## packages/nsh/reference/react/fixtures/index.ts

```ts
import { MobileCommentComposerFixture } from "./mobile-comment-composer";
```

```ts
  ["mobile-comment-composer", MobileCommentComposerFixture],
```

## packages/nsh/ui-units.json

```json
    "components/chat/composer/comment/MobileCommentComposer.tsx": {
      "module": "src/ui/mobile-comment-composer.tsx",
      "exports": {
        "MobileCommentComposer": "MobileCommentComposer"
      }
    },
```

## packages/nsh/src/ui/icons/names.json

```json
  "attachment-2",
```

```json
  "double-quotes-l",
```

## packages/nsh/src/ui/icons/index.ts

```ts
import icon_attachment_2 from "./attachment-2.svg";
```

```ts
import icon_double_quotes_l from "./double-quotes-l.svg";
```

```ts
  "attachment-2": icon_attachment_2,
```

```ts
  "double-quotes-l": icon_double_quotes_l,
```

The SVG files (written by `node tools/icons.mjs`) are committed.

## packages/nsh/DOCUMENTATION.md (Units table row)

```md
| MobileCommentComposer | `packages/ui/src/components/chat/composer/comment/MobileCommentComposer.tsx` | `src/ui/mobile-comment-composer.tsx` | `data-mobile-comment-composer`, `data-composer-transient` and the buttons' `title` have no NSH counterpart. The corner is React's default `calc(1.25rem * var(--oc-corners, 1))`, 20 pt; `[corner-shape:round]` is not ported. The quote fade runs to the right in both directions where React's `--oc-to-inline-end` turns it in right-to-left. Enter handling evaluates React's `useCommentEnterSubmit` from `keyboardPolicy.ts` and `useUIStore` with the hardware keyboard lifted; an IME key is `isComposing` or key code 229, as `lib/ime.ts` reads it. `composerAutoCorrect({ isMobile: true })` is always `"on"`, passed as that value. The React keyboard tests port as the two Enter tests; Shift+Enter, Alt+Enter and the IME case need the editor's own newline, which is the `composer-editor` unit's. |
```

## Lifted props

| Prop | Stands for | Absent |
|---|---|---|
| `snippets` | `useSnippetsStore((state) => state.snippets)` (`stores/useSnippetsStore.ts`, not admitted) | no snippet triggers |
| `hasHardwareKeyboard` | `useHardwareKeyboard()` inside `useCommentEnterSubmit` (`lib/hardwareKeyboard.ts`, not admitted) | `false` |
| `fieldPicker` | `useCommentFieldPicker` (`components/comments/useCommentFieldPicker.tsx`, a hook returning JSX, in no unit of the map) | no inline snippet or emoji picker |

## Fixture

`useUIStore` is global: both fixtures set `isMobile: true`; the NSH fixture turns `mobileReturnKeySends` on with `host.params.returnKeySends` for the Enter test, the React fixture keeps it off. The theme is `getDefaultTheme` for the page's scheme on both sides.

The React test "an IME composition Enter does not attach" has no NSH assertion: the test API cannot start a composition and press Enter inside it. The unit ignores Enter while `isComposing` or key code 229, as React's `isIMECompositionEvent` does. The `enterkeyhint` checks of the React tests are DOM attributes; NSH passes `returnKeySends` to `ComposerEditor`, which owns the return key's label.

## Needs from other units

- `composer-editor`: `ComposerEditor` with React's props (`value`, `languageContext`, `onChange`, `onSelectionChange`, `onKeyDown` returning whether it handled the key, `onFocus`, `onBlur`, `placeholder`, `editable`, `autoCorrect`, `autoCapitalize`, `preserveDeferredEnterShift`, `returnKeySends`, `spellCheck`, `maxLines`, `scriptAwareWords`, `dataChatInput`, `class`, `testID`) and a callback `ref` with `focus`, `getValue`, `getSelection`, `setSelection`, `replaceRange`, `caretCoords`.
- `composer-dictation`: `ComposerDictation` with React's props.
- A unit for `useCommentFieldPicker` (and `useInlinePicker`) so the comment field gets its snippet and emoji picker.
