## `packages/nsh/harness/Harness.tsx`

```tsx
import { MobileSessionRenameFormFixture, MobileSessionRenameTranslatedFixture } from "./fixtures/mobile-session-rename-form";
  ["mobile-session-rename-form", MobileSessionRenameFormFixture],
  ["mobile-session-rename-form-translated", MobileSessionRenameTranslatedFixture],
```

## `packages/nsh/reference/react/fixtures/index.ts`

```ts
import { MobileSessionRenameFormFixture, MobileSessionRenameTranslatedFixture } from "./mobile-session-rename-form";
  ["mobile-session-rename-form", MobileSessionRenameFormFixture],
  ["mobile-session-rename-form-translated", MobileSessionRenameTranslatedFixture],
```

## `packages/nsh/ui-units.json`

```json
    "apps/MobileSessionRenameForm.tsx": {
      "module": "src/ui/mobile-session-rename-form.tsx",
      "exports": {
        "MobileSessionRenameForm": "MobileSessionRenameForm"
      }
    },
```

## `packages/nsh/DOCUMENTATION.md`

```markdown
| Mobile session rename form | `packages/ui/src/apps/MobileSessionRenameForm.tsx` | `src/ui/mobile-session-rename-form.tsx` | A native text field and press handlers take the place of HTML form submission. The AI hint uses a native tooltip and accessibility description. The WebKit-specific IME `keyCode` fallback has no native counterpart; the editor reports composition directly. |
```

## Lifted props

None added. The existing optional `aiRename` prop supplies the result of `@/components/session/useSessionAiRenameAction`. The form omits the AI action when the prop is absent.

## Controls

- Opening focuses the textbox and selects its initial title. Return or Done submits a trimmed changed title. Escape cancels; confirming or dismissing IME text does neither. The save and cancel buttons are keyboard and touch targets.
- The AI button exposes the current hint as its description. An enabled press requests the rename and dismisses the form; a disabled press does neither. Empty draft titles cancel when the AI action is present; an empty changed title without that action submits.
- The translated capture mounts the real Arabic catalog in both fixtures so the accessible labels, hint, text direction and logical indentation are exercised together.
