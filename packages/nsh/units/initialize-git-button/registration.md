## `packages/nsh/harness/Harness.tsx`

```tsx
import { InitializeGitButtonFixture } from "./fixtures/initialize-git-button";
  ["initialize-git-button", InitializeGitButtonFixture],
```

## `packages/nsh/reference/react/fixtures/index.ts`

```ts
import { InitializeGitButtonFixture } from "./initialize-git-button";
  ["initialize-git-button", InitializeGitButtonFixture],
```

## `packages/nsh/ui-units.json`

```json
    "components/views/git/InitializeGitButton.tsx": {
      "module": "src/ui/initialize-git-button.tsx",
      "exports": {
        "InitializeGitButton": "InitializeGitButton"
      }
    },
```

## `packages/nsh/DOCUMENTATION.md`

```markdown
| Initialize Git button | `packages/ui/src/components/views/git/InitializeGitButton.tsx` | `src/ui/initialize-git-button.tsx`: guards home and drive roots, initializes Git through OpenCode, and waits for repository detection before disappearing | The browser Runtime API hook and directory and Git stores are not admitted. The native host supplies those values and the store-backed refresh. Form `type="button"` has no native equivalent. |
```

## Lifted props

| Prop | React source | Default |
|---|---|---|
| `homeDirectory` | `@/stores/useDirectoryStore` | With no known home, `canOfferGitInitialization` still excludes an empty path and filesystem roots. |
| `git` | `@/hooks/useRuntimeAPIs` | Uses the Git API registered by the native runtime bridge. |
| `recheckRepository` | `@/stores/useGitStore` | Invalidates the Git adapter cache and checks the directory through the Git API. Pass the host's store-backed refresh to update the surrounding view when detection succeeds. |

`initializeGit` optionally supplies the initialization operation. It defaults to the shared OpenCode client. `busy` lets the host show an initialization already in progress.
