# Branch integration section registration

## packages/nsh/harness/Harness.tsx

```tsx
import { BranchIntegrationSectionFixture, branchIntegrationSectionOverlayFixtures } from "./fixtures/branch-integration-section";
  ["branch-integration-section", BranchIntegrationSectionFixture],
  ...branchIntegrationSectionOverlayFixtures,
```

## packages/nsh/reference/react/fixtures/index.ts

```tsx
import { BranchIntegrationSectionFixture, branchIntegrationSectionOverlayFixtures } from "./branch-integration-section";
  ["branch-integration-section", BranchIntegrationSectionFixture],
  ...branchIntegrationSectionOverlayFixtures,
```

## packages/nsh/ui-units.json

```json
    "components/views/git/BranchIntegrationSection.tsx": {
      "module": "src/ui/branch-integration-section.tsx",
      "exports": {
        "BranchIntegrationSection": "BranchIntegrationSection"
      }
    },
```

## packages/nsh/DOCUMENTATION.md

```markdown
| Branch integration section | `packages/ui/src/components/views/git/BranchIntegrationSection.tsx` | `src/ui/branch-integration-section.tsx` | The native dropdown and command list own popup placement, focus and group rendering. They have no `modal` override or CSS anchor variables. `branchIntegration.test.ts` exercises the Git fetch and SHA resolution outside this component; the unit tests check the target passed to the caller. |
```

## Fixture states

The base fixture shows the unlayered states in columns. The registered overlay fixtures each use their state's ID as the unit name, so one popup can receive focus without dismissing or covering another. The React fixture opens the actual dialogs and pickers before capturing them. The translated state, `branch-integration-section-translated`, sets the Arabic locale in both runtimes.

## Lifted props

No direct React imports were lifted. Search uses the admitted `@/lib/search/fuzzySearch` module. Selection, input and dialog state belong to the component. The optional `sheet` prop passes the host's layout choice to the native dialog; it defaults to the native phone layout. React's dialog makes that choice internally with `useDeviceInfo` and `useTabletLayout` from `@/lib/device`.

## Needs from other units

- `Command` accepts flat items and renders the search input, list, items, groups, separator and empty state itself. It has no separate `CommandEmpty`, `CommandGroup`, `CommandInput`, `CommandItem`, `CommandList` or `CommandSeparator` exports. The branch picker supplies pre-ranked items and uses the existing command styling and focus behavior.
- `DropdownMenu` has no `modal={false}` override. The branch picker uses its native popover presentation. The trigger width is measured in native layout; the native popup owns collision placement. Its positioner does not expose React's exact `--available-height`.
- `DialogDescription` takes a string. The normal description uses one native paragraph with a monospaced branch run, and the same sentence names the dialog's accessible description.
