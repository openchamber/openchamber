# Diff view toolbar registration

## packages/nsh/harness/Harness.tsx

```tsx
import { DiffViewToolbarFixture } from "./fixtures/diff-view-toolbar";
  ["diff-view-toolbar", DiffViewToolbarFixture],
```

## packages/nsh/reference/react/fixtures/index.ts

```ts
import { DiffViewToolbarFixture } from "./diff-view-toolbar";
  ["diff-view-toolbar", DiffViewToolbarFixture],
```

## packages/nsh/ui-units.json

```json
    "components/views/diffView/DiffViewToolbar.tsx": {
      "module": "src/ui/diff-view-toolbar.tsx",
      "exports": {
        "DiffViewToolbar": "DiffViewToolbar"
      }
    },
```

## packages/nsh/src/ui/icons/names.json

```json
  "equalizer-2",
  "space",
  "text-wrap",
```

## packages/nsh/src/ui/icons/index.ts

```ts
import icon_equalizer_2 from "./equalizer-2.svg";
import icon_space from "./space.svg";
import icon_text_wrap from "./text-wrap.svg";
  "equalizer-2": icon_equalizer_2,
  "space": icon_space,
  "text-wrap": icon_text_wrap,
```

## packages/nsh/DOCUMENTATION.md

```md
| Diff view toolbar | `packages/ui/src/components/views/diffView/DiffViewToolbar.tsx` | `src/ui/diff-view-toolbar.tsx` | The caller supplies the header placement and the result of fitting the walkthrough action. React's fit hook measures DOM children and sets CSS attributes. Native menu and tooltip behavior comes from the shared controls. |
```

## Lifted props

- `inPanelHeader?: boolean` carries `useInContextPanelHeader()` from `components/layout/contextPanelHeaderSlotContext.ts`. The default is the standalone row with its background and padding.
- `walkthroughMoved?: boolean` carries the walkthrough overflow decision from `components/views/useDiffToolbarFit.ts`. The default keeps Walkthrough out of the options menu. The toolbar samples this value when the menu opens. The caller supplies its inline actions already compacted or hidden according to the fit result.

## Needs from other units

- `context-panel-header-slot` supplies `ContextPanelHeaderToolbar`. The toolbar's children are passed directly into its slot.
- The landed `Tooltip` gates its long-press gesture on phone and tablet idioms. React also accepts touch or pen on devices with a desktop layout.

## Fixture captures

The default fixtures show the same matrix in French, including a mirrored frame and the three fit steps. `interactions.json` opens each menu variant and drives the tooltip and keyboard states. To start a fixture with one menu already open, select its frame with `state=<frame id>` and pass `popup=menu` in the React query or NSH host parameters.
