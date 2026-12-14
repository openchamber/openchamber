## `packages/nsh/harness/Harness.tsx`

```tsx
import { ExtensionRemovalsFixture } from "./fixtures/extension-removals";
  ["extension-removals", ExtensionRemovalsFixture],
```

## `packages/nsh/reference/react/fixtures/index.ts`

```tsx
import { ExtensionRemovalsFixture } from "./extension-removals";
  ["extension-removals", ExtensionRemovalsFixture],
```

## `packages/nsh/ui-units.json`

```json
    "components/sections/account/storage/ExtensionRemovals.tsx": {
      "module": "src/ui/extension-removals.tsx",
      "exports": {
        "ExtensionRemovals": "ExtensionRemovals"
      }
    },
```

## `packages/nsh/DOCUMENTATION.md`

```markdown
| Extension removals | `sections/account/storage/ExtensionRemovals.tsx` | `src/ui/extension-removals.tsx` | The caller supplies the sync-removal list, reload, keep and uninstall operations. Native Shell has no `listitem` role. There are no React tests beside this component. |
```

## Lifted props

| Prop | React module | Contract |
|---|---|---|
| `removals` | `hooks/useSyncRemovals.ts` | The hook's ordered `{ id, name }` results, including the ID fallback for a missing name. Defaults to an empty list. |
| `reload` | `hooks/useSyncRemovals.ts` | The hook's reload operation. Called once after an action settles; optional. |
| `keepSyncedExtension` | `hooks/useSyncRemovals.ts` | Takes the selected ID and resolves to the operation's success boolean. |
| `uninstallGuest` | `lib/guests/install.ts` | Takes the selected ID and resolves to the uninstall result. Its `ok` field determines success. |

`enabled` keeps its React contract. With no supplied results, the unit renders nothing. If a caller supplies rows without an action, that action reports the same failure as an unsuccessful result. The optional `busy` prop lets an owner show the disabled state while an action is already pending. With the prop omitted, the unit owns its pending state.

## Needs from other units

`settings-section` (W5) supplies `SettingsGroupTitle` with its default group heading and the `SETTINGS_HELPER_CLASS` export. The landed `button` and `sonner` units supply the action and toast controls.

## Fixture behavior

Each frame uses the same translated French messages through the real locale runtime. The RTL frame mirrors the layout and includes an Arabic extension name. The React fixture supplies the installed names through the guest store and replies to the real hook's list and action requests. A pending action drives the static busy frame in React. The error appears through the real toaster after an unsuccessful action and expires on the toaster's clock. Initial load, an empty result and disabled sync all leave the frame empty.

The action buttons take focus in row order, Keep then Remove. Enter and Space activate the focused button. Disabled buttons are skipped by Tab and reject pointer presses. Button names come from their displayed labels. The keyboard focus fill uses the same interactive overlay as React.
