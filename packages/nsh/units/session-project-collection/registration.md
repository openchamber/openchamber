# Session project collection registration

## `packages/nsh/harness/Harness.tsx`

```tsx
import { SessionProjectCollectionFixture } from "./fixtures/session-project-collection";
```

```tsx
  ["session-project-collection", SessionProjectCollectionFixture],
```

## `packages/nsh/reference/react/fixtures/index.ts`

```tsx
import { SessionProjectCollectionFixture } from "./session-project-collection";
```

```tsx
  ["session-project-collection", SessionProjectCollectionFixture],
```

## `packages/nsh/ui-units.json`

```json
    "components/session/sidebar/list/SessionProjectCollection.tsx": {
      "module": "src/ui/session-project-collection.tsx",
      "exports": {
        "SessionProjectCollection": "SessionProjectCollection"
      }
    },
```

## `packages/nsh/DOCUMENTATION.md`

```markdown
| `SessionProjectCollection` | `packages/ui/src/components/session/sidebar/list/SessionProjectCollection.tsx` | `src/ui/session-project-collection.tsx` | Gates the sidebar collection's first mount; retains it after hiding and dispatches the runtime's resolved list, search and bulk action inputs. |
```

## Lifted props

- `model` is the existing `SessionProjectScrollerModel` result, including `buildSessionSidebarRowModel` and `retainSidebarRows`, at the boundary where React dispatches to its default or custom list renderer. It also carries grouped sessions, ownership, archives, remote works, drafts, search, limits, expanded parents, rename state and folder authority. An authoritative model is required; an empty derived record would otherwise hide existing sessions.
- `scrollerActions` provides group and single-project actions. `bulk` supplies the computed folder scope lookup, inline rename command and the bulk unit's native selection/action bindings. The row model supplies folder owner IDs and the current inline editing state.
- `searchStatus` and `searchTotalCount` are the `useSidebarConversationSearch` results, including incomplete search. `holdProjectOrder` receives the visible IDs at pointer entry, or `null` when released; the owner applies the hold to its next model.
- `connectVisibleCollection` starts and disposes the owner's visible collection effects at the same first-mount boundary. The runtime host owns sidebar terminal activity, project selection, prefetch, tracked reference discovery and feed subscriptions. It publishes the resolved row order for selection and handles auto-folders and topology authority.

## Needs from other units

- Native scroller and bulk actions are direct imports. The runtime still needs to connect the host projection, selection, and lifecycle listed above. The unit does not import the React context providers or duplicate their sync and sorting internals.
- The hover wrapper is native because this surface has no DOM `display: contents` event target. Its layout should be checked alongside the scroller.
- The fixtures exercise the custom render callback with a real React collection in the reference and an explicitly supplied projection in NSH. The default scroller still needs proof with real rows after the host supplies the model.
