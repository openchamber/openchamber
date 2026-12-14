## `packages/nsh/harness/Harness.tsx`

```tsx
import { ChangeRequestDiffUnavailableFixture } from "./fixtures/change-request-diff-unavailable";
  ["change-request-diff-unavailable", ChangeRequestDiffUnavailableFixture],
```

## `packages/nsh/reference/react/fixtures/index.ts`

```ts
import { ChangeRequestDiffUnavailableFixture } from "./change-request-diff-unavailable";
  ["change-request-diff-unavailable", ChangeRequestDiffUnavailableFixture],
```

## `packages/nsh/ui-units.json`

```json
    "components/views/git/ChangeRequestDiffUnavailable.tsx": {
      "module": "src/ui/change-request-diff-unavailable.tsx",
      "exports": {
        "ChangeRequestDiffUnavailable": "ChangeRequestDiffUnavailable"
      }
    },
```

## `packages/nsh/DOCUMENTATION.md`

```markdown
| Change request diff unavailable | `views/git/ChangeRequestDiffUnavailable.tsx` | `src/ui/change-request-diff-unavailable.tsx` | The caller supplies the provider descriptor. The React integration test also covers list retention, capability gating, and skipped patch requests in `usePullRequestComparison`; those are caller behavior. |
```

## Lifted props

- `descriptor?: { label: string; terminology: { changeRequest: ChangeRequestTerm } }` supplies the display fields from `useSourceControlProvider(provider)` in `@/lib/source-control/providers/registry`. When omitted, the shared unknown-provider descriptor uses the provider ID as its label and pull request terminology. A null provider uses an empty label.
