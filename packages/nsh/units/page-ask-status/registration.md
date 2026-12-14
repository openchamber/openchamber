# page-ask-status registration

Taken from candidate `22a263691af801125fbc3045d9d0fda28efe78eb` (the wave's code candidate; its GTK phase is on hold): the unit, its states, both fixtures, the behaviour and snapshot tests and the frozen React references under `units/page-ask-status/`, unchanged. Added here: `interactions.json` (the full status in a tooltip on hover) and this file.

## packages/nsh/harness/Harness.tsx

```tsx
import { PageAskStatusFixture } from "./fixtures/page-ask-status";
```

```tsx
  ["page-ask-status", PageAskStatusFixture],
```

## packages/nsh/reference/react/fixtures/index.ts

```ts
import { PageAskStatusFixture } from "./page-ask-status";
```

```ts
  ["page-ask-status", PageAskStatusFixture],
```

## packages/nsh/ui-units.json

```json
    "components/chat/message/parts/PageAskStatus.tsx": {
      "module": "src/ui/page-ask-status.tsx",
      "exports": {
        "PageAskStatus": "PageAskStatus"
      }
    },
```

## packages/nsh/DOCUMENTATION.md (Units table row)

```md
| PageAskStatus (`components/chat/message/parts/PageAskStatus.tsx`) | `src/ui/page-ask-status.tsx` | `ask` takes the fields read from `RenderedPageAsk` (`kind`, `undelivered`). The waiting dot blinks with `clock`'s `waitingBlink` (`useWaitingBlink`). The `title` is a tooltip after 500 ms. `data-html-render-status` / `data-html-render-undelivered` have no counterpart. A `class` prop replaces React's fixed `mt-1` (default `mt-1`). |
```

## Lifted props

None.

## Needs from other units

- None. The GTK proof of the dot's blink phase is on hold with the wave.
