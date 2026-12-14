## `packages/nsh/harness/Harness.tsx`

```tsx
import { ThinkingLevelMenuFixture } from "./fixtures/thinking-level-menu";
  ["thinking-level-menu", ThinkingLevelMenuFixture],
```

## `packages/nsh/reference/react/fixtures/index.ts`

```ts
import { ThinkingLevelMenuFixture } from "./thinking-level-menu";
  ["thinking-level-menu", ThinkingLevelMenuFixture],
```

## `packages/nsh/ui-units.json`

```json
    "components/model-picker/ThinkingLevelMenu.tsx": {
      "module": "src/ui/thinking-level-menu.tsx",
      "exports": {
        "ThinkingLevelMenu": "ThinkingLevelMenu"
      }
    },
```

## `packages/nsh/DOCUMENTATION.md`

```md
| Thinking level menu | `model-picker/ThinkingLevelMenu.tsx` | `src/ui/thinking-level-menu.tsx`: caller-supplied trigger, default and provider effort choices, check mark, tooltip and keyboard hints | Native triggers have the same semantics for both values of `triggerIsButton`. The native overlay replaces `portalToBody`. The shared menu takes a side and alignment but has no `alignOffset`. |
```

## Lifted props

None. The effort formatter is already shared, and the menu reads no React stores.

## Needs from other units

The shared dropdown needs a cross-axis alignment offset that participates in collision handling to honor `contentProps.alignOffset`.
`DropdownMenuLabel` does not take the picker heading's classes, so the menu renders a native heading row with the landed picker header classes.

## Fixture states

The overview leaves just the default-only menu open so the popups do not cover other triggers. Select a single state with `host.params.state` in NSH or `?state=<id>` or `#<id>` in React. The React fixture opens that menu through its actual trigger and tags the rendered popup. The RTL state runs in Arabic.
