# work-status-primitives registration

Taken from candidate `d7939869103faaaa8cdadd316b68d4f619feb12f` (unit `work-status-value-meter`): `src/ui/work-status-value-meter.tsx`, its states, both fixtures, its test, its snapshot test and its frozen React references under `units/work-status-value-meter/`. Their contracts and test ids are unchanged; `WorkStatusMeter` also takes React's `color` (a `var(--token)` becomes that token's class, any other color is painted as given) beside the candidate's `colorToken`. `src/ui/work-status-primitives.tsx` re-exports `WorkStatusValue` and `WorkStatusMeter` from it and ports the other exports.

## packages/nsh/harness/Harness.tsx

```tsx
import { WorkStatusPrimitivesFixture } from "./fixtures/work-status-primitives";
import { WorkStatusValueMeterFixture } from "./fixtures/work-status-value-meter";
```

```tsx
  ["work-status-primitives", WorkStatusPrimitivesFixture],
  ["work-status-value-meter", WorkStatusValueMeterFixture],
```

## packages/nsh/reference/react/fixtures/index.ts

```ts
import { WorkStatusPrimitivesFixture } from "./work-status-primitives";
import { WorkStatusValueMeterFixture } from "./work-status-value-meter";
```

```ts
  ["work-status-primitives", WorkStatusPrimitivesFixture],
  ["work-status-value-meter", WorkStatusValueMeterFixture],
```

## packages/nsh/ui-units.json

```json
    "components/chat/work-status/WorkStatusPrimitives.tsx": {
      "module": "src/ui/work-status-primitives.tsx",
      "exports": {
        "WorkStatusSection": "WorkStatusSection",
        "WorkStatusCollapsibleSection": "WorkStatusCollapsibleSection",
        "WorkStatusRow": "WorkStatusRow",
        "WorkStatusValue": "WorkStatusValue",
        "WorkStatusRowAction": "WorkStatusRowAction",
        "WorkStatusPill": "WorkStatusPill",
        "WorkStatusCallout": "WorkStatusCallout",
        "WorkStatusMeter": "WorkStatusMeter",
        "WorkStatusNote": "WorkStatusNote"
      }
    },
```

## packages/nsh/src/ui/icons/names.json

```json
  "alert",
```

## packages/nsh/src/ui/icons/index.ts

```ts
import icon_alert from "./alert.svg";
```

```ts
  "alert": icon_alert,
```

`src/ui/icons/alert.svg` (from `node tools/icons.mjs`) is committed.

## packages/nsh/DOCUMENTATION.md (Units table row)

```md
| WorkStatusPrimitives (`components/chat/work-status/WorkStatusPrimitives.tsx`) | `src/ui/work-status-primitives.tsx` (Value and Meter in `src/ui/work-status-value-meter.tsx`) | `WorkStatusTouchContext` (`touchContext.ts`, a React context, not admitted) is a `touch` prop on every export. `[&:not(:first-child)]:mt-5` has no NSH variant: a section has no top margin and the list that stacks sections spaces them. The collapsible heading's absolute button over a pointer-events-none row is one pressable row with the title action nested in it (NSH gives a nested press to the inner control only); its hover and focus states use `group-hover` / `group-focus-visible` instead of `group-has-[>[aria-expanded]:hover]`. `aria-labelledby` / `aria-describedby` become `accessibilityLabel` (the title) and `accessibilityDescription` (a text summary); `aria-controls` (`controlsId`) is not set. An icon color that is not `var(--token)` is drawn muted (`Icon` takes no style). A `WorkStatusPill` background that is neither `var(--token)` nor `color-mix(in srgb, var(--token) N%, transparent)` is painted as given. Tooltip classes keep `max-w-[320px]` without the `100vw - 24px` cap. |
```

## Lifted props

- `touch?: boolean` on every component — `WorkStatusTouchContext` of `components/chat/work-status/touchContext.ts` (not admitted). Absent: `false`, the context's default.

`useUIStore` (admitted) holds the collapsible sections' expansion as in React.

## Needs from other units

- `work-status-section-list` (and other callers that stack sections): put `gap-5` between sections, standing for `[&:not(:first-child)]:mt-5`, and pass `touch`.
- `icon`: a `style` (or a color prop) so an icon can take a color that is not a theme token.

## Test host

The `escape` parameter binds Escape for the whole app before any row does. A hint opened by the pointer takes one Escape to hide; the next one must reach the app, also after the pointer left.
