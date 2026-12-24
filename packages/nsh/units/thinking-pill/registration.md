# Thinking pill registration

## `packages/nsh/harness/Harness.tsx`

```tsx
import { ThinkingPillFixture, ThinkingPillMobileFixture } from "./fixtures/thinking-pill";
  ["thinking-pill", ThinkingPillFixture],
  ["thinking-pill-mobile", ThinkingPillMobileFixture],
```

## `packages/nsh/reference/react/fixtures/index.ts`

```ts
import { ThinkingPillFixture, ThinkingPillMobileFixture } from "./thinking-pill";
  ["thinking-pill", ThinkingPillFixture],
  ["thinking-pill-mobile", ThinkingPillMobileFixture],
```

## `packages/nsh/ui-units.json`

```json
    "components/session/ThinkingPill.tsx": {
      "module": "src/ui/thinking-pill.tsx",
      "exports": {
        "ThinkingPill": "ThinkingPill"
      }
    },
```

## `packages/nsh/DOCUMENTATION.md`

```md
| Thinking pill | `session/ThinkingPill.tsx` | `src/ui/thinking-pill.tsx` | The native menu supplies the button role and Return/Space activation that React's `div` trigger lacks. The disabled pill stays plain text. `portalToBody` uses the native overlay. |
```

## Lifted props

`isMobile?: boolean` receives `useDeviceInfo().isMobile` from `packages/ui/src/lib/device.ts`. Omit it for the 28-point desktop trigger; `true` uses the 32-point mobile trigger.

## Fixture coverage

The desktop matrix loads the French catalog, opens the selected sample on mount and tags the real popup rows through the trigger's `aria-controls`. The reference dump reads the body portal in place. `thinking-pill-mobile` sets the React fixture's hosted surface before mounting because all React pills on a page share one device snapshot. It uses the same mobile state definition as the native fixture.

Tab reaches the enabled trigger. Down and Up open on the first and last item, respectively. Arrows and Ctrl+N/P move the highlight in the menu. Choosing an item reports its value and closes the menu. Escape closes without reporting a value and returns focus to the trigger. The disabled pill has no tab stop or action. React has no loading or error branch.

## Test host

The keyboard tests run on the Linux host, where a press moves focus as in the browser. The reopening tests hold the clock, so the key arrives while the menu is still closing. With a running clock the test host sometimes reopens it without highlighting a row; the live app highlights it either way.
