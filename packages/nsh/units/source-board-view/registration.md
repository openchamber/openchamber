# Source board view registration

## packages/nsh/harness/Harness.tsx

```tsx
import { SourceBoardViewFixture } from "./fixtures/source-board-view";
  ["source-board-view", SourceBoardViewFixture],
```

## packages/nsh/reference/react/fixtures/index.ts

```ts
import { SourceBoardViewFixture } from "./source-board-view";
  ["source-board-view", SourceBoardViewFixture],
```

## packages/nsh/ui-units.json

```json
    "components/sourceBoard/SourceBoardView.tsx": {
      "module": "src/ui/source-board-view.tsx",
      "exports": {
        "SourceBoardView": "SourceBoardView",
        "MobileSourceBoard": "MobileSourceBoard"
      }
    },
```

## packages/nsh/src/ui/icons/names.json

```json
  "arrow-left",
  "discuss",
  "record-circle",
```

## packages/nsh/src/ui/icons/index.ts

```ts
import icon_arrow_left from "./arrow-left.svg";
import icon_discuss from "./discuss.svg";
import icon_record_circle from "./record-circle.svg";
  "arrow-left": icon_arrow_left,
  "discuss": icon_discuss,
  "record-circle": icon_record_circle,
```

## packages/nsh/DOCUMENTATION.md

```md
| SourceBoardView / MobileSourceBoard | `components/sourceBoard/SourceBoardView.tsx` | `src/ui/source-board-view.tsx`: source selectors, discovery states, desktop split and compact list, mobile list and preview, and action dialogs | The host resolves repository and tracker data, binds settings and runtime operations, and persists the list width. |
```

## Lifted props

- `open`, `project`, `projects`, `repository`, `repositoryTabs`, `trackerTabs`, `trackersPending`, `container` and `active` supply the UI store, project selection, repository discovery, source routing and tracker mapping results. Project changes and repository changes must clear stale repository focus at the host.
- `active.browser` carries the reference browser result and native keyboard navigation. `active.preview` and `active.controls` carry the scoped reference details, read/write context, attachments and mutation capabilities that React gets from its source-control and tracker hooks.
- The host owns pinning repository links and deciding when to fall back to an external URL. Supply `pinnedDiscoveryFailed` and `retryPinnedDiscovery` while a pinned link's folder cannot be resolved.
- `trackerFocus` and `readFocusedTrackerItem` carry the original provider, instance, identifier and URL. The unit keeps the full URL for search if the targeted detail read fails.
- `onScreenChange` lets the host revalidate and manage live item interest. `onWorktreeCreated` opens the session draft at the returned worktree path.

## Needs from other units

`ReferenceBrowserSearch` needs to expose its input ref and test ID. `ReferenceBrowserList` and the host must agree on the browser model. The native dependency units supply the read-only preview, source pickers, across-repository notice, split actions and the two dialogs. Native accessibility has an adjustable control for the resize grip; it does not expose the DOM's `separator` role.

## Coverage

The paired fixtures cover the empty, unavailable, repository discovery pending and failed, tracker startup, desktop split and compact, mobile list, RTL and disconnected tracker site cases. The native site test asserts the exact instance and identifier read, the exact fallback URL and the absence of the active site's issue. Repository-backed previews, pinning and external fallback, the mobile preview return path and per-action dialog payloads still need paired states and assertions.
