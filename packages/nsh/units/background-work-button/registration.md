# background-work-button registration

## packages/nsh/harness/Harness.tsx

```
import { BackgroundWorkButtonFixture } from "./fixtures/background-work-button";
  ["background-work-button", BackgroundWorkButtonFixture],
  ["background-work-button-open", BackgroundWorkButtonFixture],
  ["background-work-button-base", BackgroundWorkButtonFixture],
  ["background-work-button-narrow", BackgroundWorkButtonFixture],
  ["background-work-button-rtl", BackgroundWorkButtonFixture],
  ["background-work-button-rtl-narrow", BackgroundWorkButtonFixture],
  ["background-work-button-unassigned", BackgroundWorkButtonFixture],
  ["background-work-button-intrinsic", BackgroundWorkButtonFixture],
  ["background-work-button-disabled", BackgroundWorkButtonFixture],
```

## packages/nsh/reference/react/fixtures/index.ts

```
import { BackgroundWorkButtonFixture } from "./background-work-button";
  ["background-work-button", BackgroundWorkButtonFixture],
  ["background-work-button-open", BackgroundWorkButtonFixture],
  ["background-work-button-base", BackgroundWorkButtonFixture],
  ["background-work-button-narrow", BackgroundWorkButtonFixture],
  ["background-work-button-rtl", BackgroundWorkButtonFixture],
  ["background-work-button-rtl-narrow", BackgroundWorkButtonFixture],
  ["background-work-button-unassigned", BackgroundWorkButtonFixture],
  ["background-work-button-intrinsic", BackgroundWorkButtonFixture],
  ["background-work-button-disabled", BackgroundWorkButtonFixture],
```

## packages/nsh/ui-units.json

```
    "components/chat/components/BackgroundWorkButton.tsx": {
      "module": "src/ui/background-work-button.tsx",
      "exports": {
        "BackgroundWorkButton": "BackgroundWorkButton"
      }
    },
```

## packages/nsh/DOCUMENTATION.md

```md
| Background work button | `components/chat/components/BackgroundWorkButton.tsx` | `src/ui/background-work-button.tsx` preserves the named action, keyboard-visible ring and tooltip, and the touch/pen hold behavior | Shortcut overrides are supplied by the caller. The native tooltip overlay cannot keep itself open by taking the pointer over its bubble. |
```

## Lifted props

- `shortcut` is the value produced by `formatShortcutForDisplay(getEffectiveShortcutCombo('background_session_work', shortcutOverrides))`. Omit it for the platform default; pass the real displayed override, including `Unassigned` for a cleared binding. React fixtures set the real shortcut store before focus/hover; Native Shell fixtures pass the result.
- React's component has no disabled prop. The Native Shell disabled view is paired with a real React button disabled by its fieldset, so both skip focus/actions and announce the same button name.

## Needs from other units

- `src/ui/tooltip.tsx` uses an overlay that never takes the pointer. React keeps the bubble open when the pointer moves into it. The shared interaction JSON only accepts press/hover/focus/key/type/wait; hold duration and movement are exercised by the native behavior test.

## React test mapping

No colocated React test. Native tests check pointer hover delay and exit, keyboard focus with Enter and Space, Escape dismissal, disabled behavior, and touch hold/movement with no stray action. A translated narrow RTL frame exists on both sides, and the layout test requires height, width, fill and actual tooltip text.
