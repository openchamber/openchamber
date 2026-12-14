## `packages/nsh/harness/Harness.tsx`

```tsx
import { SavedSecretsListFixture } from "./fixtures/saved-secrets-list";
  ["saved-secrets-list", SavedSecretsListFixture],
```

## `packages/nsh/reference/react/fixtures/index.ts`

```ts
import { SavedSecretsListFixture } from "./fixtures/saved-secrets-list";
  ["saved-secrets-list", SavedSecretsListFixture],
```

## `packages/nsh/ui-units.json`

```json
    "components/sections/shared/SavedSecretsList.tsx": {
      "module": "src/ui/saved-secrets-list.tsx",
      "exports": {
        "SavedSecretsList": "SavedSecretsList"
      }
    },
```

## `packages/nsh/DOCUMENTATION.md`

```md
| Saved secrets list | `packages/ui/src/components/sections/shared/SavedSecretsList.tsx` | `src/ui/saved-secrets-list.tsx` | The remove hint uses a native hover tooltip for HTML `title`. NSH can expose the list but has no `listitem` role for its rows. The React module has no colocated tests. |
```

## Lifted props

None. The caller already supplies the names, disabled state, and removal callback.

## Needs from other units

- `settings-section` exports `SETTINGS_FIELD_LABEL_CLASS` and `SETTINGS_ICON_BUTTON_CLASS`.
- `settings-info-hint` takes `testID` on its actual button. The interaction fixture uses that ID with `-popup` appended for the tooltip. Tabbing to the button opens the hint. Enter, Space, a click or tap on the button toggle it. Escape, blur and an outside press dismiss it. The button exposes its localized name and expansion state, including when removal is disabled.

## Fixture locale

Both fixtures use the German catalog for every frame because NSH's locale applies to the whole window. The RTL frame explicitly mirrors the layout.
