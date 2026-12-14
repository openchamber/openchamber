# reference-branch-row registration

## packages/nsh/harness/Harness.tsx

```tsx
import { ReferenceBranchRowFixture } from "./fixtures/reference-branch-row";
```

```tsx
  ["reference-branch-row", ReferenceBranchRowFixture],
```

## packages/nsh/reference/react/fixtures/index.ts

```ts
import { ReferenceBranchRowFixture } from "./reference-branch-row";
```

```ts
  ["reference-branch-row", ReferenceBranchRowFixture],
```

## packages/nsh/ui-units.json

```json
    "components/references/ReferenceBranchRow.tsx": {
      "module": "src/ui/reference-branch-row.tsx",
      "exports": {
        "ReferenceBranchRow": "ReferenceBranchRow"
      }
    },
```

## packages/nsh/src/ui/icons/names.json

In its sorted place; then `node tools/icons.mjs` (the SVG file is committed):

```json
  "arrow-right",
```

## packages/nsh/src/ui/icons/index.ts

Written by `node tools/icons.mjs`:

```ts
import icon_arrow_right from "./arrow-right.svg";
```

```ts
  "arrow-right": icon_arrow_right,
```

## packages/nsh/DOCUMENTATION.md

```md
| ReferenceBranchRow | `components/references/ReferenceBranchRow.tsx` | `src/ui/reference-branch-row.tsx`: the Branch row of a pull request preview: the label cell and the value cell (head → base in monospace when the host has branch heads, the base alone otherwise, each truncated), and the base change control when `canChangeReferenceBase` allows it (not linked, branch write access, the host's base change, a read context, a refresh to run) | Returns the two cells as React's `dt` / `dd`; the parent lays them out in its two columns (React's `dl` grid; the value cell grows). `descriptor` and `readContext` are what `useSourceControlProvider(reference.provider)` and `useRepositoryReadContext(directory)` return (neither module is in `shared-modules.json`); without them the unit draws what React draws before the registry and the binding answer (the unknown provider, no read context: no base change control). The React fixture drives the real component with a provider registry holding a base-changing and a fixed provider and a runtime whose `repositoryBinding` binds each state's directory, so every state is reached on both sides |
```

## Lifted props

| Prop | Stands for |
|---|---|
| `descriptor?: SourceControlProviderDescriptor` (default `unknownProviderDescriptor(reference.provider)`, as React's hook returns while the registry lacks it) | `useSourceControlProvider(reference.provider)` (`lib/source-control/providers/registry`) |
| `readContext?: SourceControlReadContext \| "missing" \| null` (default `null`, as React's hook returns while the binding loads) | `useRepositoryReadContext(directory)` (`components/references/referenceSources`) |
| `isMobile?: boolean` (default `false`) | `useDeviceInfo().isMobile` (`lib/device`), passed to the base picker as `sheet` |

## Needs from other units

- `source-board-meta-editors` (not written yet): `SourceBoardBase` with `pull`, `context`, `onChanged`, `sheet`, and a `testID` on its trigger (a button named `sourceBoard.base.edit`), which `interactions.json` presses and focuses.

## React tests mapped

- `ReferenceBranchRow.test.tsx` (`canChangeReferenceBase`: write access false / true / unset; linked; no host base change; no read context; no refresh): one state each (`heads`, `changeable`, `write-unknown`, `linked`, `host-cannot-change`, `no-context` and `no-directory`, `no-refresh`), and the behavior test asserts the control is offered exactly in the changeable states, and that React offers it in the same states.
