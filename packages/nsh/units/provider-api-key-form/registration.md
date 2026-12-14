# provider-api-key-form registration

## packages/nsh/harness/Harness.tsx

```
import { ProviderApiKeyFormFixture } from "./fixtures/provider-api-key-form";
  ["provider-api-key-form", ProviderApiKeyFormFixture],
```

## packages/nsh/reference/react/fixtures/index.ts

```
import { ProviderApiKeyFormFixture } from "./provider-api-key-form";
  ["provider-api-key-form", ProviderApiKeyFormFixture],
```

## packages/nsh/ui-units.json

```json
    "components/sections/providers/ProviderApiKeyForm.tsx": {
      "module": "src/ui/provider-api-key-form.tsx",
      "exports": {
        "ProviderApiKeyForm": "ProviderApiKeyForm"
      }
    },
```

## packages/nsh/DOCUMENTATION.md

```md
| Provider API key form | `sections/providers/ProviderApiKeyForm.tsx` | `src/ui/provider-api-key-form.tsx` on the ported input, button, toast, `settings-info-hint` and `provider-form-fields`: the key with Save key (Return saves), the key method's extra fields, the required-field error, the trimmed key and answered fields sent once, success and failure toasts, the key cleared after a save | `type="password"`: the landed `Input` has no secure entry. `@xl:` container queries are a row at 576 pt and wider, measured from the form's own width. `console.error` on a failed save is dropped; the toast stays. The field rules (`provider-oauth.ts`) are not admitted: a lifted prop; the `ProviderApiKeyForm.test.tsx` cases are ported in `tests/ui/provider-api-key-form.test.tsx` against the fixture's rules |
```

## Lifted props

- `fieldRules?: { isAnswerableField, defaultFieldValues, firstUnansweredField, collectFieldAnswer, fieldLabel }` — `./provider-oauth.ts` (not admitted: its module also holds the OAuth flow). Absent: the key method's form is not shown and only the bare key is sent.

## Needs from other units

- `provider-form-fields` (not written yet): `ProviderFormFields` (`fields`, `values`, `onChange(fieldKey, value)`).
- `settings-info-hint` (W5, not written yet): `SettingsInfoHint` with its text as children.
- `input` (`src/ui/input/input.tsx`): a secure (password) entry.
