## packages/nsh/harness/Harness.tsx

```tsx
import { ProjectActionsProviderFixture } from "./fixtures/project-actions-provider";
  ["project-actions-provider", ProjectActionsProviderFixture],
```

## packages/nsh/reference/react/fixtures/index.ts

```ts
import { ProjectActionsProviderFixture } from "./project-actions-provider";
  ["project-actions-provider", ProjectActionsProviderFixture],
```

## packages/nsh/ui-units.json

```json
    "components/layout/ProjectActionsProvider.tsx": {
      "module": "src/ui/project-actions-provider.tsx",
      "exports": {
        "ProjectActionsProvider": "ProjectActionsProvider"
      }
    },
```

## packages/nsh/DOCUMENTATION.md

```md
| Project actions provider | `packages/ui/src/components/layout/ProjectActionsProvider.tsx` | `src/ui/project-actions-provider.tsx`: routes the project reference and directory to the host scope without adding a view | The app supplies the active project context and draft space target. The runner-backed `ProjectActionsScope` has no unit mapping and must be supplied by the host. |
```

## Lifted props

| Prop | React source | When omitted |
|---|---|---|
| `context` | `@/hooks/useProjectActionsContext` | No active project context. |
| `draftSpace` | `@/lib/locations/useDraftRemoteTarget` | No remote draft target. |
| `scope` | `@/components/layout/ProjectActionsScope` | Children render without a project actions runner. |

## Needs from other units

The NSH app must supply a runner-backed `ProjectActionsScope` as `scope`. The React scope and its `useProjectActionsRunner` hook have no mapped unit. The scope receives the resolved `projectRef`, `directory`, and `children`.

There is no `ProjectActionsProvider.test.tsx` in React. The tests in `useProjectActionsContext.test.ts` cover owner lookup before the context reaches this provider and stay with that hook. The provider has no controls or input handlers.

Both fixtures expose no project, a local draft, a preparing remote draft, a ready remote draft and a ready draft with no owner. The React fixture seeds the real project, session, space and terminal stores. Its child observes availability and the directory selected by the real runner without starting an action. The NSH fixture asserts the exact owner reference and directory passed to the injected scope.
