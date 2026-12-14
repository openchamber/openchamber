# scroll-to-bottom-button registration

## packages/nsh/harness/Harness.tsx

```tsx
import { ScrollToBottomButtonFixture } from "./fixtures/scroll-to-bottom-button";
```

```tsx
  ["scroll-to-bottom-button", ScrollToBottomButtonFixture],
```

## packages/nsh/reference/react/fixtures/index.ts

```ts
import { ScrollToBottomButtonFixture } from "./scroll-to-bottom-button";
```

```ts
  ["scroll-to-bottom-button", ScrollToBottomButtonFixture],
```

## packages/nsh/ui-units.json

```json
    "components/chat/components/ScrollToBottomButton.tsx": {
      "module": "src/ui/scroll-to-bottom-button.tsx",
      "exports": {
        "default": "default"
      }
    },
```

## packages/nsh/src/ui/icons/names.json

```json
  "arrow-down",
```

## packages/nsh/src/ui/icons/index.ts

```ts
import icon_arrow_down from "./arrow-down.svg";
```

```ts
  "arrow-down": icon_arrow_down,
```

The SVG file is committed.

## packages/nsh/theme/derived.json

```json
    "oc-surface-floating": {
      "light": "var(--surface-elevated)",
      "dark": "color-mix(in oklab, var(--surface-elevated) 40%, var(--surface-background))"
    },
```

The pill's fill is `.oc-surface-floating` of `design-system.css` (`.dark .oc-surface-floating` mixes 40 % of the elevated fill into the chat's background); the unit draws it as `bg-oc-surface-floating`, so `node theme/codegen.mjs` must run once this line lands.

## packages/nsh/DOCUMENTATION.md

```md
| Scroll to bottom | `chat/components/ScrollToBottomButton.tsx` | `src/ui/scroll-to-bottom-button.tsx`: the floating pill above the composer, faded in and out with `visible`, taking presses only while visible; scroll to bottom; while working and visible, the agent's status label beside it and the background-work button when the work can go to the background; the pill rides above the floating panels by their clearance | The status label (`useAgentStatusLabel` over `useAssistantStatus` and the providers' model names), `useBackgroundSessionWork` and the floating panel clearance (`registerFloatingPanelClearanceReader`, the `--chat-floating-panel-clearance` variable) are lifted props; `chat-input-column` is its desktop value (48rem wide, 1rem side padding); `[corner-shape:round]` has no counterpart (the default corner is round) |
```

## Lifted props

| Prop | Stands for |
|---|---|
| `workingLabel?: string \| null` | `useAgentStatusLabel(working.isWorking ? working.status : null, modelName)` of `@/hooks/useAgentStatusLabel`, over `useAssistantStatus()` of `@/hooks/useAssistantStatus` and the model name from `useConfigStore.providers` with `getProviderModelDisplayName` |
| `canBackground?: boolean` | `useAssistantStatus().working.canBackground` |
| `onBackgroundWork?: () => void` | `useBackgroundSessionWork()` of `@/hooks/useBackgroundSessionWork` |
| `floatingPanelClearance?: number` | `--chat-floating-panel-clearance`, which `registerFloatingPanelClearanceReader` of `components/chat/composer/state/composerInsetReaders.ts` measures |

## Needs from other units

- `background-work-button`: `BackgroundWorkButton` with React's `onClick` and `class` for `className`.

## Fixture notes

React's status label needs a live session in the sync stores, so no state shows a label; the working state without a status is drawn on both sides, and the label path is covered only by NSH props.
