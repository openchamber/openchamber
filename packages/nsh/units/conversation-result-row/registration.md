# conversation-result-row registration

## packages/nsh/harness/Harness.tsx

```tsx
import { ConversationResultRowFixture } from "./fixtures/conversation-result-row";
  ["conversation-result-row", ConversationResultRowFixture],
```

## packages/nsh/reference/react/fixtures/index.ts

```ts
import { ConversationResultRowFixture } from "./conversation-result-row";
  ["conversation-result-row", ConversationResultRowFixture],
```

## packages/nsh/ui-units.json

The codemod also re-added entries of other landed units that the base's file lacks; only this unit's entry is listed here.

```json
    "components/search/ConversationResultRow.tsx": {
      "module": "src/ui/conversation-result-row.tsx",
      "exports": {
        "ConversationResultRow": "ConversationResultRow"
      }
    },
```

## packages/nsh/DOCUMENTATION.md

```md
| ConversationResultRow | `components/search/ConversationResultRow.tsx` → `src/ui/conversation-result-row.tsx` | `SearchMetaList` (not a unit of the map) is drawn by a private component in the same file, with `SearchMetaItem` (its `icon` an NSH element) exported from it. The `data-conversation-*` and `data-search-meta*` attributes have no counterpart; the fixture's test IDs stand in. `dir="auto"` follows from NSH's first-strong paragraph direction; a `dir="ltr"` item sets `direction: "ltr"`. `oc-ui-start-align` is `text-start`. The author span's `me-1` is `pe-1` on the nested span (a span takes padding, not margin). The meta item's `title` is a `tooltip`. React's test that the title line is a span inside the button (no `div`) has no counterpart. |
```

## Lifted props

- `contextItems?: readonly SearchMetaItem[]` stands for `components/search/conversationContextItems.ts` (not in shared-modules.json; it builds React `Icon` and `TimelineProjectIcon` elements). The caller builds the items from `context` with the same kind labels (`search.omni.result.context.*`, `sessions.sidebar.group.machine`). Absent: no meta line, as React draws without `context`. `context` stays in the props type for parity and is not read.
- `excerptSegments?: readonly MatchSegment[]` stands for `lib/messageSearch.ts` (`leadWithMatch(splitSnippet(result.excerpt.snippet), mobile ? 48 : 20)`; not in shared-modules.json). Absent: the snippet drawn as one unmatched segment.

## Needs from other units

- Whoever renders the row in NSH (the omni search list) passes `contextItems` and `excerptSegments`, until `lib/messageSearch.ts` and `conversationContextItems.ts` are admitted or ported.

## React fixture

The React fixture passes the states' meta items as `context.extras` of an otherwise empty context, so React's `conversationContextItems` returns exactly them, and tags the row's parts by their `data-*` attributes with `Tagger`; a divider takes the index of the item after it.
