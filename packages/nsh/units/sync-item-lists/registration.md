# SyncItemLists registration

## packages/nsh/harness/Harness.tsx

```ts
import { SyncItemListsFixture } from "./fixtures/sync-item-lists";
  ["sync-item-lists", SyncItemListsFixture],
```

## packages/nsh/reference/react/fixtures/index.ts

```ts
import { SyncItemListsFixture } from "./sync-item-lists";
  ["sync-item-lists", SyncItemListsFixture],
```

## packages/nsh/ui-units.json

```json
    "components/sections/account/storage/SyncItemLists.tsx": {
      "module": "src/ui/sync-item-lists.tsx",
      "exports": {
        "SyncItemLists": "SyncItemLists"
      }
    },
```

## packages/nsh/DOCUMENTATION.md

```md
| SyncItemLists | `packages/ui/src/components/sections/account/storage/SyncItemLists.tsx` | `src/ui/sync-item-lists.tsx`: sync counts, disclosure, and translated display reasons | The desktop key hint is attached to the row rather than the title span. NSH uses its native paragraph wrapping and has no `overflow-wrap: anywhere` setting or `listitem` role. |
```

## Lifted props

None. `deferred` and `skipped` keep their React types. `defaultOpen`, `onOpenChange`, and `testID` are optional NSH disclosure and test hooks.

## Needs from other units

The shared `CollapsibleTrigger` announces its expanded state. It does not forward the `accessibilityControls` relationship to the panel that React exposes through `aria-controls`.
