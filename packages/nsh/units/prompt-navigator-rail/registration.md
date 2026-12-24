# packages/nsh/harness/Harness.tsx

```tsx
import { PromptNavigatorRailFixture } from "./fixtures/prompt-navigator-rail";
  ["prompt-navigator-rail", PromptNavigatorRailFixture],
```

# packages/nsh/reference/react/fixtures/index.ts

```ts
import { PromptNavigatorRailFixture } from "./prompt-navigator-rail";
  ["prompt-navigator-rail", PromptNavigatorRailFixture],
```

# packages/nsh/ui-units.json

```json
    "components/chat/components/PromptNavigatorRail.tsx": {
      "module": "src/ui/prompt-navigator-rail.tsx",
      "exports": {
        "PromptNavigatorRail": "PromptNavigatorRail"
      }
    },
```

# packages/nsh/DOCUMENTATION.md

```md
| Prompt navigator rail | `chat/components/PromptNavigatorRail.tsx` | `src/ui/prompt-navigator-rail.tsx`: pointer and keyboard opening, history paging, prompt selection and full-text search | The host supplies history retention and React's provider-aware preview formatter. The native list owns its scroll boundary. Native accessibility exposes the active option and controlled list; there is no equivalent of `aria-autocomplete="list"` or a type-specific `aria-haspopup="listbox"`. |
```

## Lifted props

- `pinned` replaces `components/chat/chatColumnSession.ts`'s `useChatColumnActions().pinned`. It defaults to `false`.
- `retainSessionHistory` replaces `sync/sync-context.tsx`'s `useSessionMessageLoader().retainSessionHistory`. Without a retention callback, the rail browses the supplied history without holding it in the host.
- `getMessagePreview` replaces `components/chat/lib/messagePreview.ts` and the `descriptorOf` closure from `lib/source-control/providers/registry.ts`. A host can supply the provider-aware formatter. Without it, raw text parts can include serialized quoted context; provider-aware summaries and prioritization of the typed prompt require the formatter.
- `filterPromptEntries` replaces `components/chat/lib/promptNavigatorSearch.ts`. By default, search matches untruncated text parts with a case-insensitive substring.

The admitted `stores/useUIStore.ts` supplies the main column's shortcut state and chat width. The optional `isPromptNavigatorPanelOpen` and `setPromptNavigatorPanelOpen` let a caller provide an independent shortcut state. `defaultPointerOpen` sets the initial pointer-open state without taking keyboard focus.

## Needs from other units

- The landed `Input` wrapper does not forward a ref, a combobox role, controlled-list and active-descendant relationships, or composition events. The rail uses the native input directly with that unit's field surface and edges.
- The landed `ScrollableOverlay` does not accept a focusable role, accessibility label or active descendant, or keyboard bindings. Its enclosing listbox owns focus, relationships and keys.

`arrow-up-s`, `loader-4`, `search` and the rail's theme tokens are already registered.

## Test host

The pointer test uses the `base` state. `five-ticks` is 46 px high, so its open list has no height and the test host does not report it.
