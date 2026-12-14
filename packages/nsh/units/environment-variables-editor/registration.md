# environment-variables-editor registration

## packages/nsh/harness/Harness.tsx

```
import { EnvironmentVariablesEditorFixture } from "./fixtures/environment-variables-editor";
  ["environment-variables-editor", EnvironmentVariablesEditorFixture],
```

## packages/nsh/reference/react/fixtures/index.ts

```
import { EnvironmentVariablesEditorFixture } from "./environment-variables-editor";
  ["environment-variables-editor", EnvironmentVariablesEditorFixture],
```

## packages/nsh/src/ui/icons/names.json

```
  "pencil",
```

## packages/nsh/src/ui/icons/index.ts

```
import icon_pencil from "./pencil.svg";
  "pencil": icon_pencil,
```

## packages/nsh/ui-units.json

```json
    "components/sections/shared/EnvironmentVariablesEditor.tsx": {
      "module": "src/ui/environment-variables-editor.tsx",
      "exports": {
        "EnvironmentVariablesEditor": "EnvironmentVariablesEditor"
      }
    },
```

## packages/nsh/DOCUMENTATION.md

```md
| Environment variables editor | `sections/shared/EnvironmentVariablesEditor.tsx` | `src/ui/environment-variables-editor.tsx` on the ported input, button and `settings-section`: the names, empty note, replace in place (Save, Cancel, Return), remove, add with name validation (Return in either field adds), every control disabled while a change runs | `type="password"`: the landed `Input` has no secure entry, so values show as typed. The icon buttons' `title` tooltips are not ported. `ENVIRONMENT_VARIABLE_NAME_PATTERN` (`lib/environmentApi`, not admitted) is a lifted prop whose default is React's pattern. The `NAME` placeholder is React's literal, not a catalog key |
```

## Lifted props

- `environmentVariableNamePattern?: RegExp` — `ENVIRONMENT_VARIABLE_NAME_PATTERN` from `lib/environmentApi.ts` (not admitted: it imports `runtimeFetch`). Absent: React's own rule `/^[A-Za-z_][A-Za-z0-9_]*$/` applies (the constant's value, so the unit validates names as React does without the module).

## Needs from other units

- `input` (`src/ui/input/input.tsx`): a secure (password) entry for React's `type="password"`.
- `settings-section` (`src/ui/settings-section.tsx`, not written yet): `SETTINGS_HELPER_CLASS`, `SETTINGS_ICON_BUTTON_CLASS`.
