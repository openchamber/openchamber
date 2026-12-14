## `packages/nsh/harness/Harness.tsx`

```tsx
import { NestedRepoResolutionStatesFixture } from "./fixtures/nested-repo-resolution-states";
  ["nested-repo-resolution-states", NestedRepoResolutionStatesFixture],
```

## `packages/nsh/reference/react/fixtures/index.ts`

```ts
import { NestedRepoResolutionStatesFixture } from "./nested-repo-resolution-states";
  ["nested-repo-resolution-states", NestedRepoResolutionStatesFixture],
```

## `packages/nsh/ui-units.json`

```json
    "components/views/git/NestedRepoResolutionStates.tsx": {
      "module": "src/ui/nested-repo-resolution-states.tsx",
      "exports": {
        "NestedRepoResolutionStates": "NestedRepoResolutionStates"
      }
    },
```

## `packages/nsh/DOCUMENTATION.md`

```md
| Nested repository resolution states | `views/git/NestedRepoResolutionStates.tsx` | `src/ui/nested-repo-resolution-states.tsx`: discovery, retry, repository checking, initialization and the optional empty-state footer | HTML `type="button"` has no native equivalent. The initialization unit owns its enabled and busy states and its Git action. |
```

## Lifted props

None. `NestedRepoDiscovery` is a type-only import from `@/stores/useGitStore`; the React caller already supplies the discovery result through `nestedRepos`.

## Needs from other units

`initialize-git-button` must export `InitializeGitButton` with `directory` and the standard NSH `testID` forwarded to its button. For the fixture, it should render with an eligible directory and hide for `/`. The child's fixture owns the busy, disabled and activation paths.

## Fixture behavior

The fixture uses the German catalog for longer labels. The RTL frame mirrors the retry icon and label. The fixture keeps the discovery result unchanged after Retry, as the Git view does while the retry is pending. Tab focuses Retry and displays the hover fill. Return and Space each activate it once. Layout checks use the panel bounds for loading states because the spinner's transformed bounds change as it rotates.
