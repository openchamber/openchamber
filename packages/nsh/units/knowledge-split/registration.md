# KnowledgeSplit registration

## packages/nsh/harness/Harness.tsx

```tsx
import { KnowledgeSplitFixture } from "./fixtures/knowledge-split";
  ["knowledge-split", KnowledgeSplitFixture],
```

## packages/nsh/reference/react/fixtures/index.ts

```ts
import { KnowledgeSplitFixture } from "./knowledge-split";
  ["knowledge-split", KnowledgeSplitFixture],
```

## packages/nsh/ui-units.json

```json
    "components/session/project-context/KnowledgeSplit.tsx": {
      "module": "src/ui/knowledge-split.tsx",
      "exports": {
        "KnowledgeSplit": "KnowledgeSplit"
      }
    },
```

## packages/nsh/DOCUMENTATION.md

```md
| Knowledge split | `components/session/project-context/KnowledgeSplit.tsx` | `src/ui/knowledge-split.tsx`: a 380-point vertical list and a detail pane that shows the caller's hint when no entry is open | The shared native overlay puts its thumb at the logical end; React pins the thumb to the physical right. The split owns no buttons or shortcuts. |
```

## Lifted props

None. The caller already passes the translated `emptyLabel`, the `list` and the open `detail`.

## Needs from other units

`ScrollableOverlay` owns thumb placement. It needs a physical-right thumb option to match React in RTL when the user scrolls. Its existing `outerClass` sets the fixed column width without an `outerStyle` prop.

## Coverage

No colocated React test targets this component. The fixtures cover an empty list, an unselected list, an open entry alongside an overflowing list, a wrapped German hint at narrow width, and an Arabic RTL frame. The headless test scrolls the list and checks that the entry stays put. Entry selection, Escape, and controls inside either pane belong to their callers.
