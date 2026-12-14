# Gitignored toggle button

## `packages/nsh/harness/Harness.tsx`

```tsx
import { GitignoredToggleButtonFixture } from "./fixtures/gitignored-toggle-button";
  ["gitignored-toggle-button", GitignoredToggleButtonFixture],
  ["gitignored-toggle-button-base", GitignoredToggleButtonFixture],
  ["gitignored-toggle-button-on", GitignoredToggleButtonFixture],
  ["gitignored-toggle-button-narrow", GitignoredToggleButtonFixture],
  ["gitignored-toggle-button-rtl", GitignoredToggleButtonFixture],
  ["gitignored-toggle-button-files-toolbar", GitignoredToggleButtonFixture],
```

## `packages/nsh/reference/react/fixtures/index.ts`

```tsx
import { GitignoredToggleButtonFixture } from "./gitignored-toggle-button";
  ["gitignored-toggle-button", GitignoredToggleButtonFixture],
  ["gitignored-toggle-button-base", GitignoredToggleButtonFixture],
  ["gitignored-toggle-button-on", GitignoredToggleButtonFixture],
  ["gitignored-toggle-button-narrow", GitignoredToggleButtonFixture],
  ["gitignored-toggle-button-rtl", GitignoredToggleButtonFixture],
  ["gitignored-toggle-button-files-toolbar", GitignoredToggleButtonFixture],
```

## `packages/nsh/ui-units.json`

```json
    "components/layout/GitignoredToggleButton.tsx": {
      "module": "src/ui/gitignored-toggle-button.tsx",
      "exports": {
        "GitignoredToggleButton": "GitignoredToggleButton"
      }
    },
```

## `packages/nsh/DOCUMENTATION.md`

```markdown
| Gitignored toggle button | `packages/ui/src/components/layout/GitignoredToggleButton.tsx` | `src/ui/gitignored-toggle-button.tsx` | The host supplies and persists the preference; the React setting uses browser events. The landed toolbar button does not accept `className`, so a caller's button size override waits on that unit. No colocated React tests. |
```

## Lifted props

- `showGitignored` stands for `useFilesViewShowGitignored()` from `@/lib/filesViewShowGitignored`. With no host value, the button starts off and toggles locally.
- `onShowGitignoredChange(next)` stands for `setFilesViewShowGitignored(next)` from the same module. The host can update and persist the shared preference through this callback.

## Needs from other units

- `ToolbarTooltipButton` from `src/ui/action-toolbar/action-toolbar.tsx` needs to forward `className` to the button. The Files toolbar requests a 32-point button; the landed primitive keeps its 24-point default. The `files-toolbar` fixture shows the difference. The icon class is forwarded through the existing `iconClass` prop.
- `ToolbarTooltipButton` owns its tooltip and does not expose its open state or a popup test ID. The hover scripts open the real tooltip and the headless test waits for its translated text. Native tooltip dismissal and focus behavior come from the landed tooltip.

## Fixture states

Each state alias mounts a fresh fixture so React can seed its single shared preference before rendering. The bare unit name uses the `base` state. The Arabic tooltip uses the existing longer translation and opens on hover.
