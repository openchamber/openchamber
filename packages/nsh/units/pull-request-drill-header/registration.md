# pull-request-drill-header registration

### packages/nsh/harness/Harness.tsx

```tsx
import { PullRequestDrillHeaderFixture } from "./fixtures/pull-request-drill-header";
  ["pull-request-drill-header", PullRequestDrillHeaderFixture],
```

### packages/nsh/reference/react/fixtures/index.ts

```ts
import { PullRequestDrillHeaderFixture } from "./pull-request-drill-header";
  ["pull-request-drill-header", PullRequestDrillHeaderFixture],
```

### packages/nsh/ui-units.json

```json
    "components/views/git/PullRequestDrillHeader.tsx": {
      "module": "src/ui/pull-request-drill-header.tsx",
      "exports": {
        "PullRequestDrillHeader": "PullRequestDrillHeader"
      }
    },
```

### packages/nsh/DOCUMENTATION.md

```md
| Pull request drill header | `views/git/PullRequestDrillHeader.tsx` | `src/ui/pull-request-drill-header.tsx`: `GitDrillHeader` for one pull request (back to the provider's pull or merge requests, the title with the reference, revision and entry title, the head → base or the fork's repository as meta, refresh with its tooltip, disabled while refreshing) | `dir="ltr"` on the meta is `writingDirection: "ltr"` on its text |
```

## Lifted props

| Prop | Stands for | Absent |
|---|---|---|
| `revisionSuffix?: (source) => string` | `revisionSuffix` (`lib/diff/pullRequestDiff.ts`, not in shared-modules.json) | No revision in the title |

## Needs from other units

- git-drill-header: `GitDrillHeader` with React's props plus `testID`.
