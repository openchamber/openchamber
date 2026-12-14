## `packages/nsh/harness/Harness.tsx`

```tsx
import { SettingsSplitStageFixture } from "./fixtures/settings-split-stage";
  ["settings-split-stage", SettingsSplitStageFixture],
```

## `packages/nsh/reference/react/fixtures/index.ts`

```ts
import { SettingsSplitStageFixture } from "./settings-split-stage";
  ["settings-split-stage", SettingsSplitStageFixture],
```

## `packages/nsh/ui-units.json`

```json
    "components/views/SettingsSplitStage.tsx": {
      "module": "src/ui/settings-split-stage.tsx",
      "exports": {
        "SettingsSplitStage": "SettingsSplitStage"
      }
    },
```

## `packages/nsh/DOCUMENTATION.md`

```markdown
| Settings split stage | `packages/ui/src/components/views/SettingsSplitStage.tsx` | `src/ui/settings-split-stage.tsx`: the sidebar stays mounted while the detail pane is shown; each pane has its own vertical scroller and error boundary | Error details follow the shared native `ErrorBoundary`; there is no React component stack. |
```

## Lifted props

None. `showSidebar`, `sidebar` and `content` are the original props.

## Needs from other units

The landed `ErrorBoundary` uses English labels for its default fallback. It needs to resolve the existing `errorBoundary.*` translation keys in the active locale. This unit uses the shared fallback as it is.
