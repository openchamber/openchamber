# reference-markdown-editor registration

### packages/nsh/harness/Harness.tsx

```tsx
import { ReferenceMarkdownEditorFixture } from "./fixtures/reference-markdown-editor";
```

```tsx
  ["reference-markdown-editor", ReferenceMarkdownEditorFixture],
```

### packages/nsh/reference/react/fixtures/index.ts

```ts
import { ReferenceMarkdownEditorFixture } from "./reference-markdown-editor";
```

```ts
  ["reference-markdown-editor", ReferenceMarkdownEditorFixture],
```

### packages/nsh/ui-units.json

```json
    "components/references/ReferenceMarkdownEditor.tsx": {
      "module": "src/ui/reference-markdown-editor.tsx",
      "exports": {
        "ReferenceMarkdownEditor": "ReferenceMarkdownEditor"
      }
    },
```

### packages/nsh/DOCUMENTATION.md

```md
| Reference Markdown editor | `references/ReferenceMarkdownEditor.tsx` | `src/ui/reference-markdown-editor.tsx` on the ported `ComposerEditor` with the emoji inline picker: Escape cancels, Mod+Enter (Cmd or Ctrl) saves, Enter is a new line, 12 lines at most, the `field` look (`bg-field-bg`, the field's hairline brightening on focus, `bg-field-bg-hover` on hover, dimmed while disabled) | `isIMECompositionEvent`: an NSH `KeyEvent` carries no `isComposing`/`keyCode`, so composition is left to `ComposerEditor`, which must not deliver keys while an input method composes; `event.preventDefault()`: returning `true` from `onKeyDown` is the handled signal; `useOptionalThemeSystem` is the lifted `themeVariant` prop, defaulting to the window's color scheme; `typography-markdown` is `text-[14px]` (`--text-markdown`), the mobile 16 px bump is not ported |
```

## Lifted props

- `themeVariant?: "light" | "dark"`: stands for `useOptionalThemeSystem()` (`contexts/useThemeSystem.ts`, not in `shared-modules.json`); it sets the composer language's `fileIconVariant`. Absent, the unit reads NSH's `colorScheme()`, which is what the theme system gives React in the app; React without a provider falls back to `dark`.
- `accessibilityLabel?: string`: React's `aria-label`, the NSH name for it; absent, the placeholder labels the editor as in React.

## Needs from other units

- `composer-editor` (`./composer-editor`): `ComposerEditor` with React's props (`value`, `onChange(change: ComposerChange)`, `onSelectionChange`, `onKeyDown(event: KeyEvent) => boolean`, `languageContext`, `placeholder`, `editable`, `spellCheck`, `maxLines`, `dataChatInput`), plus `class`, `accessibilityLabel` and `ref?: (handle: ComposerEditorHandle) => void` (the NSH form of `forwardRef`, as `scrollable-overlay` and `command` do); exports the types `ComposerChange`, `ComposerSelection`, `ComposerEditorHandle` (`getValue`, `getSelection`, `setSelection`, `replaceRange`, `focus({ preventScroll })`, `caretCoords`). Its `onKeyDown` must not be called while an input method composes (React's `isIMECompositionEvent` guard here), and `editable={false}` must make the input disabled.
- `use-inline-picker` (`./use-inline-picker`): `useInlinePicker(host)` called in the component body, returning `{ sync, handleKeyDown(event: KeyEvent), picker }`, where `picker` is a JSX child (element or accessor).
- `emoji-inline-picker` (`./emoji-inline-picker`): `emojiInlinePicker`.
