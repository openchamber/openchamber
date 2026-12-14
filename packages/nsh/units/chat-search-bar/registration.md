# Chat search bar

## `packages/nsh/harness/Harness.tsx`

```tsx
import { ChatSearchBarFixture } from "./fixtures/chat-search-bar";

  ["chat-search-bar", ChatSearchBarFixture],
```

## `packages/nsh/reference/react/fixtures/index.ts`

```tsx
import { ChatSearchBarFixture } from "./chat-search-bar";

  ["chat-search-bar", ChatSearchBarFixture],
```

## `packages/nsh/ui-units.json`

```json
    "components/chat/search/ChatSearchBar.tsx": {
      "module": "src/ui/chat-search-bar.tsx",
      "exports": {
        "ChatSearchBar": "ChatSearchBar"
      }
    },
```

## `packages/nsh/DOCUMENTATION.md`

```markdown
| Chat search bar | `packages/ui/src/components/chat/search/ChatSearchBar.tsx` | `src/ui/chat-search-bar.tsx` | Search results and transcript navigation come from the host. DOM range painting, virtual row walking and mutation observation stay with the transcript adapter. NSH announces the counter through a polite live region. |
```

## Lifted props

- `searchResults` returns the ordered, paginated result and highlight terms for a trimmed query and session, or a terminal status. The host applies the minimum-term rule and the search limits from `lib/messageSearch.ts` and `ChatSearchBar.tsx`, and obtains highlight terms from `chatSearchHighlight.ts`. With no provider, an empty query is idle and a nonempty query returns unavailable.
- `scrollNode` keeps the React prop name. It accepts a native transcript adapter or `null`. The adapter owns the operations from `searchMatchNavigation.ts`, `chatSearchHighlight.ts`, and `reasoningReveal.ts`: landing or interrupting a viewport request, painting visible matches and the current match, keeping highlights fresh as rows mount, and clearing any reasoning reveal. With `null`, the counter and wraparound navigation still work.
- `debouncedQuery` can supply the result of `hooks/useDebouncedValue.ts`. The owner receives edits through `onQueryChange`. Without those props, the bar handles its own 200 ms debounce.

The fixture seeds `initialQuery` so each search status can be captured without typing.

## Needs from other units

The existing Button, Tooltip, and Icon ports provide the controls. All four glyphs are registered. For full tooltip parity on hybrid devices, the shared Tooltip needs to distinguish touch or pen long presses from mouse presses and suppress the click after a long press. Its hover handling is native.

## Test scope

The four `ChatSearchBar` cases in `searchMatchNavigation.test.tsx` carry over as adapter assertions: queued steps, interruption, replaying the only match, and replaying from the previous locator. The remainder of that file and `chatSearchHighlight.test.ts` exercise DOM row discovery, range ownership, and viewport geometry. Those belong to the transcript adapter.
