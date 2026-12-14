# Lane status icon registration

## `packages/nsh/harness/Harness.tsx`

```ts
import { LaneStatusIconEnglishFixture, LaneStatusIconFixture } from "./fixtures/lane-status-icon";
  ["lane-status-icon", LaneStatusIconFixture],
  ["lane-status-icon-en", LaneStatusIconEnglishFixture],
```

## `packages/nsh/reference/react/fixtures/index.ts`

```ts
import { LaneStatusIconEnglishFixture, LaneStatusIconFixture } from "./lane-status-icon";
  ["lane-status-icon", LaneStatusIconFixture],
  ["lane-status-icon-en", LaneStatusIconEnglishFixture],
```

## `packages/nsh/ui-units.json`

```jsonc
    "components/multirun/LaneStatusIcon.tsx": {
      "module": "src/ui/lane-status-icon.tsx",
      "exports": {
        "LaneStatusIcon": {
          "name": "LaneStatusIcon",
          "rename": {
            "className": {
              "to": "className",
              "classes": true
            }
          }
        }
      }
    },
```

## `packages/nsh/src/ui/icons/names.json`

```jsonc
  "alert",
  "shield",
  "stop",
  "time",
```

## `packages/nsh/src/ui/icons/index.ts`

```ts
import icon_alert from "./alert.svg";
import icon_shield from "./shield.svg";
import icon_stop from "./stop.svg";
import icon_time from "./time.svg";
  "alert": icon_alert,
  "shield": icon_shield,
  "stop": icon_stop,
  "time": icon_time,
```

## `packages/nsh/DOCUMENTATION.md`

```md
| Lane status icon | `multirun/LaneStatusIcon.tsx` | `src/ui/lane-status-icon.tsx`: eight status glyphs, localized hover titles and the shared spinner | Chromium draws the `title` bubble outside the document, so hover compares the closed state after moving away. The headless test checks the translated native tooltip while it is open. |
```

## Lifted props

None. The status type and label keys come from the admitted `lib/multirun/laneStatus.ts`.

## Needs from other units

None. Static icons stay decorative, with the status label on their wrapper. The shared spinner carries its own image role and label.
