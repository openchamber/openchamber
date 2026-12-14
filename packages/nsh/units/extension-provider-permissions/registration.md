## `packages/nsh/harness/Harness.tsx`

```tsx
import { ExtensionProviderPermissionsFixture } from "./fixtures/extension-provider-permissions";
  ["extension-provider-permissions", ExtensionProviderPermissionsFixture],
```

## `packages/nsh/reference/react/fixtures/index.ts`

```ts
import { ExtensionProviderPermissionsFixture } from "./extension-provider-permissions";
  ["extension-provider-permissions", ExtensionProviderPermissionsFixture],
```

## `packages/nsh/ui-units.json`

```json
    "components/sections/extensions/ExtensionProviderPermissions.tsx": {
      "module": "src/ui/extension-provider-permissions.tsx",
      "exports": {
        "ExtensionProviderPermissions": "ExtensionProviderPermissions"
      }
    },
```

## `packages/nsh/DOCUMENTATION.md`

```markdown
| Extension provider permissions | `packages/ui/src/components/sections/extensions/ExtensionProviderPermissions.tsx` | `src/ui/extension-provider-permissions.tsx` | None. The component shows read-only permission details and has no React tests of its own. |
```

## Lifted props

None. The component takes the original `guest: InstalledGuest` prop.

## Needs from other units

`src/ui/settings-section.tsx` from W5 must export `SETTINGS_HELPER_CLASS` with meta typography at 12.5 pt and an 18 pt line height, and `text-muted-foreground`.

## Fixture coverage

Both fixtures use the French catalog throughout so the same permission states exercise translated copy. The RTL frame explicitly mirrors the text alignment. The unit renders static text and has no interactive controls or interaction steps.
