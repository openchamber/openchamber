# Integrate commits section registration

## `packages/nsh/harness/Harness.tsx`

```tsx
import { IntegrateCommitsSectionFixture } from "./fixtures/integrate-commits-section";
  ["integrate-commits-section", IntegrateCommitsSectionFixture],
```

## `packages/nsh/reference/react/fixtures/index.ts`

```ts
import { IntegrateCommitsSectionFixture } from "./integrate-commits-section";
  ["integrate-commits-section", IntegrateCommitsSectionFixture],
```

## `packages/nsh/ui-units.json`

```json
    "components/views/git/IntegrateCommitsSection.tsx": {
      "module": "src/ui/integrate-commits-section.tsx",
      "exports": {
        "IntegrateCommitsSection": "IntegrateCommitsSection"
      }
    },
```

## `packages/nsh/src/ui/icons/names.json`

```json
  "split-cells-horizontal",
```

## `packages/nsh/src/ui/icons/index.ts`

```ts
import icon_split_cells_horizontal from "./split-cells-horizontal.svg";
  "split-cells-horizontal": icon_split_cells_horizontal,
```

## `packages/nsh/DOCUMENTATION.md`

```md
| Integrate commits section | `packages/ui/src/components/views/git/IntegrateCommitsSection.tsx` | `src/ui/integrate-commits-section.tsx` | The host supplies plan reads, commit summaries, integration and session metadata writes. Native menu bounds replace the browser's `--available-height`; the port uses `Command`'s item API and native autofocus. There are no colocated React tests. |
```

## Lifted props

| Prop | React module and default |
|---|---|
| `computeIntegratePlan` | `@/lib/git/integrateWorktreeCommits`. Without a service, the section stays idle, like a failed plan request in React. |
| `integrateWorktreeCommits` | `@/lib/git/integrateWorktreeCommits`. Without a service, a loaded preview remains readable and Move is disabled. |
| `getGitCommitSummaries` | `@/lib/gitApi`. Without a service, the plan stays visible and the preview shows its unavailable state. |
| `setWorktreeMetadata` | `@/sync/session-ui-store`. Bind this to the active session's metadata write. Without a binding, selecting a target stays local, as when React has no current session. |

## Needs from other units

- `command` does not export the composable `CommandEmpty`, `CommandGroup`, `CommandInput`, `CommandItem`, or `CommandList`. This unit uses its items, empty label, grouped results, controlled query and autofocus. The shared Command owns the search and group chrome, including its group heading typography and scroll gutters.
- `action-toolbar` does not export the generic React `ButtonTooltip`. This unit uses its underlying `Tooltip` port, including the 8 px offset.

## Fixture behavior

The React fixture answers the app's Git requests at the HTTP boundary. It clicks the rendered controls to expand the commit list, hold the running move and open the branch pickers. The fixture suppresses focus-out between its two open pickers so the capture includes results and the empty list in one frame. Both fixtures render the French catalog, with one right-to-left frame containing an Arabic branch name.
