# knowledge-actions registration

## packages/nsh/harness/Harness.tsx

```tsx
import { KnowledgeActionsFixture } from "./fixtures/knowledge-actions";
  ["knowledge-actions", KnowledgeActionsFixture],
```

## packages/nsh/reference/react/fixtures/index.ts

```ts
import { KnowledgeActionsFixture } from "./knowledge-actions";
  ["knowledge-actions", KnowledgeActionsFixture],
```

## packages/nsh/ui-units.json

```json
    "components/session/project-context/KnowledgeActions.tsx": {
      "module": "src/ui/knowledge-actions.tsx",
      "exports": {
        "KnowledgePinToggle": "KnowledgePinToggle",
        "KnowledgeMenu": "KnowledgeMenu",
        "KnowledgeRowContextMenu": "KnowledgeRowContextMenu"
      }
    },
```

## packages/nsh/src/ui/icons/names.json

```json
  "pushpin-2",
  "pushpin-2-fill",
```

## packages/nsh/src/ui/icons/index.ts

```ts
import icon_pushpin_2 from "./pushpin-2.svg";
import icon_pushpin_2_fill from "./pushpin-2-fill.svg";
  "pushpin-2": icon_pushpin_2,
  "pushpin-2-fill": icon_pushpin_2_fill,
```

(`node tools/icons.mjs` writes both after the names are added; the two SVG files are committed.)

## packages/nsh/DOCUMENTATION.md

```md
| KnowledgePinToggle, KnowledgeMenu, KnowledgeRowContextMenu | `components/session/project-context/KnowledgeActions.tsx` | `src/ui/knowledge-actions.tsx` | `KNOWLEDGE_ICON_BUTTON_CLASS` and the hover-reveal classes of `knowledgeRowStyle.ts` are written as React's classes (the module is not shared); the reveal still reads `useUIStore`'s `isMobile`. `data-row-tooltip` becomes `rowTooltip(label)`. A menu item's `hint` (`title`) is not shown: NSH's `DropdownMenuItem` has no tooltip. `KnowledgeRowContextMenu`'s `render` is a function of the children (`(children) => JSX.Element`), since NSH cannot clone a React element around its children. `type="button"` has no counterpart. |
```

## Lifted props

| Prop | Stands for |
|---|---|
| `KnowledgePinToggle.attachLabel` | `usePinAttachLabel()` of `components/session/project-context/useSessionKnowledgePins.ts` (not in shared-modules.json): the "Add a copy to this session" text for a remote session; absent: `t("rightSidebar.contextNotesTodo.pin.attach")`, React's label for a local session |

## Needs from other units

- `dropdown-menu`: `DropdownMenuItem` has no `title`/tooltip prop for React's `title={item.hint}`.
- The rows that render these controls (knowledge cards, sections) must carry the `group/knowledge` class, as React's do, for `group-hover/knowledge:` and `group-has-[:focus-visible]/knowledge:` to reveal them; whether NSH's class engine supports named groups and `group-has-[…]` is unverified here.
