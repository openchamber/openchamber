# SyncActions registration

## packages/nsh/harness/Harness.tsx

```tsx
import { SyncActionsFixture } from "./fixtures/sync-actions";
  ["sync-actions", SyncActionsFixture],
```

## packages/nsh/reference/react/fixtures/index.ts

```tsx
import { SyncActionsFixture } from "./sync-actions";
  ["sync-actions", SyncActionsFixture],
```

## packages/nsh/ui-units.json

```json
    "components/views/git/SyncActions.tsx": {
      "module": "src/ui/sync-actions.tsx",
      "exports": {
        "SyncActions": "SyncActions"
      }
    },
```

## packages/nsh/src/ui/icons/names.json

```json
  "arrow-down",
  "download",
```

## packages/nsh/src/ui/icons/index.ts

```ts
import icon_arrow_down from "./arrow-down.svg";
import icon_download from "./download.svg";
  "arrow-down": icon_arrow_down,
  "download": icon_download,
```

## packages/nsh/DOCUMENTATION.md

```markdown
| SyncActions | `components/views/git/SyncActions.tsx` | `src/ui/sync-actions.tsx`: split Git sync control, branch counts, remote actions and reasons | The caller passes the Git toolbar's density; NSH applies its own menu and tooltip placement and keyboard focus behavior. |
```

## Lifted props

- `density` replaces the ancestor's `data-git-header-compact` and `data-git-header-tight` attributes from `GitHeader.tsx` and their rules in `packages/ui/src/index.css`. It defaults to `"full"`. Compact keeps the counts and tight hides them.
- `defaultMenuOpen` forwards the initial open state to the shared dropdown. The fixture uses it for the menu preview.
- The unit reads no app stores. Locale comes from NSH's i18n runtime. `GitRemote` is a type-only import from the API types that `lib/gitApi.ts` re-exports.

## Needs from other units

- `ButtonTooltip` uses the existing native `Tooltip` mapping in `ui-units.json`.
- The shared `Button` has no way to opt out of pointer focus for the nested remove button. Native press ownership keeps a removal from selecting its fetch row, and keeps the disabled remove area from falling through to fetch.
- The shared dropdown provides its own scroll viewport. The popup host does not expose a test ID for the menu surface; fixtures tag its controls and rows.
- Native tooltip dismissal follows the native pointer and focus. The detached and blocked sync reasons also open on Tab and dismiss on Escape. Native hover tooltips do not intercept Escape.
