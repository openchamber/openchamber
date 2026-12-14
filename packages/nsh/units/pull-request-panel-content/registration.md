# Pull request panel content registration

## `packages/nsh/harness/Harness.tsx`

```tsx
import { PullRequestPanelContentFixture } from "./fixtures/pull-request-panel-content";
  ["pull-request-panel-content", PullRequestPanelContentFixture],
```

## `packages/nsh/reference/react/fixtures/index.ts`

```ts
import { PullRequestPanelContentFixture } from "./pull-request-panel-content";
  ["pull-request-panel-content", PullRequestPanelContentFixture],
```

## `packages/nsh/ui-units.json`

```json
    "components/layout/PullRequestPanelContent.tsx": {
      "module": "src/ui/pull-request-panel-content.tsx",
      "exports": {
        "PullRequestPanelContent": "PullRequestPanelContent"
      }
    },
```

## `packages/nsh/DOCUMENTATION.md`

```md
| Pull request panel content | `layout/PullRequestPanelContent.tsx` | `src/ui/pull-request-panel-content.tsx`: switches between the pull request view and the missing-folder pane | The folder presence lookup is supplied by the caller as `folderGone`; `folderPresence.ts` is outside the shared registry. |
```

## Lifted props

- `folderGone?: boolean` carries the result of `useFolderGone(directory || null)` from `packages/ui/src/lib/locations/folderPresence.ts`. The caller supplies the result for the current directory. An omitted value shows the pull request view, as it does before folder presence is known. An empty directory also shows the pull request view.

## Needs from other units

- `folder-gone-pane` exports `FolderGonePane` and accepts the original `directory` string.
- `pull-request-view` exports `PullRequestView`, callable without props, with its ordinary empty state when no effective directory is selected.

## Verification scope

The panel has no styled container or controls of its own. The fixtures measure the frame and its real child's text. The reference seeds folder presence for the panel directory and leaves the pull request view's separately resolved effective directory empty. Loading, repository errors, disabled controls, focus and keyboard handling belong to the child units. There is no colocated React test for this panel.
