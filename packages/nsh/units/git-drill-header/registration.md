# Git drill header registration

## packages/nsh/harness/Harness.tsx

```tsx
import { GitDrillHeaderFixture } from "./fixtures/git-drill-header";
  ["git-drill-header", GitDrillHeaderFixture],
```

## packages/nsh/reference/react/fixtures/index.ts

```ts
import { GitDrillHeaderFixture } from "./git-drill-header";
  ["git-drill-header", GitDrillHeaderFixture],
```

## packages/nsh/ui-units.json

```json
    "components/views/git/GitDrillHeader.tsx": {
      "module": "src/ui/git-drill-header.tsx",
      "exports": {
        "GitDrillHeader": "GitDrillHeader"
      }
    },
```

## packages/nsh/src/ui/icons/names.json

```json
  "arrow-left",
```

## packages/nsh/src/ui/icons/index.ts

```ts
import icon_arrow_left from "./arrow-left.svg";
  "arrow-left": icon_arrow_left,
```

## packages/nsh/DOCUMENTATION.md

```md
| Git drill header | `views/git/GitDrillHeader.tsx` | `src/ui/git-drill-header.tsx` | The browser's native title hint uses an NSH tooltip. The back control uses a native view because the ported Button has no ref or tooltip anchor. |
```

## Lifted props

None.

## Needs from other units

The shared Button would need to forward its native ref and accept a tooltip on the press target before it could replace the back view. The fixture uses Button as shipped for the slotted refresh action.
