# Composer status strip registration

## packages/nsh/harness/Harness.tsx

```tsx
import { ComposerStatusStripFixture } from "./fixtures/composer-status-strip";
  ["composer-status-strip", ComposerStatusStripFixture],
```

## packages/nsh/reference/react/fixtures/index.ts

```ts
import { ComposerStatusStripFixture } from "./fixtures/composer-status-strip";
  ["composer-status-strip", ComposerStatusStripFixture],
```

## packages/nsh/ui-units.json

```json
    "components/chat/ComposerStatusStrip.tsx": {
      "module": "src/ui/composer-status-strip.tsx",
      "exports": {
        "ComposerStatusStrip": "ComposerStatusStrip"
      }
    },
```

## packages/nsh/src/ui/icons/names.json

```json
  "alert",
  "time",
```

## packages/nsh/src/ui/icons/index.ts

```ts
import icon_alert from "./alert.svg";
import icon_time from "./time.svg";
  "alert": icon_alert,
  "time": icon_time,
```

## packages/nsh/DOCUMENTATION.md

```md
| Composer status strip | `packages/ui/src/components/chat/ComposerStatusStrip.tsx` | `src/ui/composer-status-strip.tsx`: status text, optional decorative icon or shared spinner, one-line truncation and the taller phone row | NSH has no `status` role, so the strip uses a named group with polite announcements. The native icon registry contains the glyphs OpenChamber uses here; an unbundled icon name draws no glyph. |
```

## Lifted props

None. The component already takes its status text and icon choice from its caller.

## Needs from other units

None.
