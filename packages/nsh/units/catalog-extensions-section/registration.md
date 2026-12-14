# catalog-extensions-section: registration

### packages/nsh/harness/Harness.tsx

```tsx
import { CatalogExtensionsSectionFixture } from "./fixtures/catalog-extensions-section";
```

```tsx
  ["catalog-extensions-section", CatalogExtensionsSectionFixture],
```

### packages/nsh/reference/react/fixtures/index.ts

```ts
import { CatalogExtensionsSectionFixture } from "./catalog-extensions-section";
```

```ts
  ["catalog-extensions-section", CatalogExtensionsSectionFixture],
```

### packages/nsh/ui-units.json

```json
    "components/sections/integrations/CatalogExtensionsSection.tsx": {
      "module": "src/ui/catalog-extensions-section.tsx",
      "exports": {
        "CatalogExtensionsSection": "CatalogExtensionsSection"
      }
    },
```

### packages/nsh/DOCUMENTATION.md (Units table row)

```md
| catalog-extensions-section | `components/sections/integrations/CatalogExtensionsSection.tsx` | `src/ui/catalog-extensions-section.tsx` | Reads the admitted guests store and `catalogExtensions` (the catalog, each card's state) through the state binding; installing, updating, enabling, removing, closing a guest's tabs and the approval check are lifted (below). The run guard against a runtime switch (`getRuntimeKey`) and every toast are as React has them. `space-y-3` is `gap-3`; docs links open with NSH `openUrl`; the icon logo is looked up by name. |
```

## Lifted props

| Prop | Stands for (packages/ui module) | Absent |
|---|---|---|
| `extensionActions.loadCatalog` | `loadGuestCatalog()` (`lib/guests/load-catalog.ts`) | the catalog is not loaded here |
| `extensionActions.install` / `update` / `setEnabled` / `uninstall` | `installGuest`, `updateGuest`, `setGuestEnabled`, `uninstallGuest` (`lib/guests/install.ts`, `lib/guests/updates.ts`) | the actions do nothing |
| `extensionActions.closeTabs` | `closeGuestTabsById` (`lib/guests/tabs.ts`) | nothing |
| `extensionActions.needsApproval` | `guestNeedsApproval` (`lib/guests/capabilities.ts`) | never opens Extensions after install |
| `mobileSurface` | `isMobileSurfaceRuntime()` (`lib/runtimeSurface.ts`) | `false`: the section shows |

## Needs from other units

- Not written yet, used with React's names and props (`className`/`contentClassName` as `class`/`contentClass`) plus `testID`: `settings-section` (`SettingsSection`), `integration-catalog-card` (`IntegrationCatalogCard`, `IntegrationCatalogStatusTone`), `file-type-icon`.

## Fix pass

- The guests store is one global store in both runtimes, so one page draws one catalog: the compared states keep the default catalog (Excalidraw not installed, Resource monitor with an update). The other card states (needs approval, paused, blocked, installed with and without a version, loading, unsupported) are NSH fixture scenarios chosen by the `guests` host parameter (`catalogScenarios` in the states file) and covered by the behavior test, not by the React comparison.
- The React fixture now tags each card, its trigger and its action buttons (order from the shared `getCatalogExtensionState`), and the remove dialog with its buttons (remembering which state's Remove was pressed; `PortalsInFixture` moves it into the fixture), so the interactions play on both fixtures.
- interactions.json (new file): opening each card by press and by Return, hover on a card, installing (busy), the remove dialog, cancelling it by button and Escape, a card in RTL.
- Behavior test, with the intent of `catalogExtensions.test.ts`: approval outranks pause and update, pause outranks update, the actions per kind, install's repository URL, remove's confirm and cancel with the guest id, enable's arguments, blocked and installed states, the loading state's busy actions, no section when unsupported, the docs URL; the layout comparison must compare at least one node.

## Needs from other units (fix pass)

- `integration-catalog-card`: the trigger carries `<testID>-trigger`, the test id this unit's tests and the React fixture use.
