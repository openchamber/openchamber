# skills-catalog-page registration

## packages/nsh/harness/Harness.tsx

```tsx
import { SkillsCatalogPageFixture } from "./fixtures/skills-catalog-page";
  ["skills-catalog-page", SkillsCatalogPageFixture],
```

## packages/nsh/reference/react/fixtures/index.ts

```ts
import { SkillsCatalogPageFixture } from "./skills-catalog-page";
  ["skills-catalog-page", SkillsCatalogPageFixture],
```

## packages/nsh/ui-units.json

```json
    "components/sections/skills/catalog/SkillsCatalogPage.tsx": {
      "module": "src/ui/skills-catalog-page.tsx",
      "exports": { "SkillsCatalogPage": "SkillsCatalogPage" }
    },
```

## packages/nsh/src/ui/icons/names.json

```json
  "edit",
  "github",
  "star",
```

## packages/nsh/src/ui/icons/index.ts

```ts
import icon_edit from "./edit.svg";
import icon_github from "./github.svg";
import icon_star from "./star.svg";
  "edit": icon_edit,
  "github": icon_github,
  "star": icon_star,
```

## packages/nsh/DOCUMENTATION.md

```md
| SkillsCatalogPage | `components/sections/skills/catalog/SkillsCatalogPage.tsx` | `src/ui/skills-catalog-page.tsx`: scoped catalog, source/source status cards, all-source search, single-source batch selection, install/add/edit/remove and per-location uninstall | The host supplies the scoped catalog store and settings operations. Native focus, shortcuts and date/number formatting replace browser adapters. |
```

## Lifted props

- `catalog` is the real scoped catalog store's snapshot and actions. The page loads sources and refreshes through it.
- `settingsDirectory`, `hasCheckout`, and `deleteSkill` are the project settings selection and installed skill mutation.
- `saveRemovedCatalog` reads settings and writes their catalog list without the selected ID. The page refreshes after a successful save.
- `onOpenUrl` allows native link navigation to be observed or supplied by the host.

## Needs from other units

`SettingsProjectSelector`, `SettingsPageLayout`, `SettingsSection`, `SkillsCatalogRows`, `AddCatalogDialog` and `InstallSkillDialog` need their React props with NSH styling. Both dialogs must use the same scoped settings/catalog service as this page.

No adjacent React page tests. `SkillsCatalogRows.test.tsx` belongs to the rows dependency. The page's behavior tests cover filtered results, selection scope, loading, labels and exact source/location mutation arguments. Rendered add/install details belong to the respective dependencies.
