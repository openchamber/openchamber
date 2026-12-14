# routing-page: registration

### packages/nsh/harness/Harness.tsx

```tsx
import { RoutingPageFixture } from "./fixtures/routing-page";
```

```tsx
  ["routing-page", RoutingPageFixture],
```

### packages/nsh/reference/react/fixtures/index.ts

```ts
import { RoutingPageFixture } from "./routing-page";
```

```ts
  ["routing-page", RoutingPageFixture],
```

### packages/nsh/ui-units.json

```json
    "components/sections/routing/RoutingPage.tsx": {
      "module": "src/ui/routing-page.tsx",
      "exports": {
        "RoutingPage": "RoutingPage"
      }
    },
```

### packages/nsh/DOCUMENTATION.md (Units table row)

```md
| routing-page | `components/sections/routing/RoutingPage.tsx` | `src/ui/routing-page.tsx` | Routing availability, readiness, the editable category list, fallback prefill, and debounced saves. A queued save keeps the runtime and save callback from the edit that scheduled it. Text limits, the new-category field's post-Enter focus, and the description's row and resize contracts depend on the shared fields. See `units/routing-page/registration.md`. |
```

## Lifted props

| Prop | Stands for (packages/ui module) | Absent |
|---|---|---|
| `routing` | `useRoutingStore` snapshot and its `load` and `saveConfig` actions (`stores/useRoutingStore.ts`) | Matches the initial store. No controls or error are shown. |
| `defaultFallback` | `useFallbackPrefill`'s resolved fallback, with a validated model reference and its variant (`hooks/useFallbackPrefill.ts`). The caller excludes the Auto model. | No prefill. A configured fallback is still shown. |
| `jevAccess` | The remaining inputs of `JevAccessNote` after `RoutingPage` forwards routing availability (`components/sections/classification/JevAccessNote.tsx`). | The note uses its defaults for an available routing service without Jev access. |

## Fixture and test mapping

The React page reads one routing store. The three baseline frames share the ready snapshot. A fixture scenario replaces the snapshot and remounts the page in the wide frame on both sides. Late defaults and server updates keep the same page mounted so they exercise reconciliation. Expansion and picker states come from their real controls.

`RoutingPage` has no React test of its own. SettingsView and the mobile back-button tests replace it with a stub. The four `useFallbackPrefill.test.tsx` cases map to saved fallback values in the NSH tests: initial prefill, a stored fallback later cleared by the server, a choice of no fallback before the default arrives, and prefill on a fresh mount.

## Needs from other units

- `settings-section`: checkbox rows need `testID` on the focusable row, with the separately focusable checkbox and info trigger. The row toggles on Enter or Space and the nested controls handle their own gestures. The two-column fields and info hints keep the React container widths and hover, click and keyboard behavior.
- `settings-page-layout`: forward the page `testID`; give the actual saving or error indicator `${testID}-save-status` so both fixtures can wait for it. The page heading stays visually hidden when `namedBySidebar` is set.
- `model-selector` and `commands-agent-selector`: forward `testID` to the trigger. The selector units own menu roles, keyboard navigation, variant and agent options, and focus restoration.
- `jev-access-note`: accept routing availability from this page and resolve the remaining inputs with the same defaults as the React note. The note owns the setup/manage action.
- `input` and `textarea`: the wrappers do not expose native `maxLength`; this page caps the stored values at 60 and 2000 characters. `Input` also needs a way to request `submitBehavior="submit"` for the add field so Enter does not blur it. `Textarea` needs a `rows` equivalent (this page uses an initial field minimum of 110 pt) and the React resize handle's separator semantics (the native handle is adjustable).
- `switch`: its port takes `label` and `onChange`; the category switch uses those props.
