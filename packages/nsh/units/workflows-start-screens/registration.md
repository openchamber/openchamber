## packages/nsh/harness/Harness.tsx

```tsx
import { WorkflowsStartScreensFixture, WorkflowsStartScreensManagedFixture } from "./fixtures/workflows-start-screens";
  ["workflows-start-screens", WorkflowsStartScreensFixture],
  ["workflows-start-screens-managed", WorkflowsStartScreensManagedFixture],
```

## packages/nsh/reference/react/fixtures/index.ts

```ts
import { WorkflowsStartScreensFixture, WorkflowsStartScreensManagedFixture } from "./workflows-start-screens";
  ["workflows-start-screens", WorkflowsStartScreensFixture],
  ["workflows-start-screens-managed", WorkflowsStartScreensManagedFixture],
```

## packages/nsh/ui-units.json

```json
    "components/chat/workflows/WorkflowsStartScreens.tsx": {
      "module": "src/ui/workflows-start-screens.tsx",
      "exports": {
        "WorkflowsEmptyState": "WorkflowsEmptyState",
        "WorkflowsEnableState": "WorkflowsEnableState"
      }
    },
```

## packages/nsh/src/ui/icons/names.json

```json
  "github",
```

## packages/nsh/src/ui/icons/index.ts

```ts
import icon_github from "./github.svg";
  "github": icon_github,
```

## packages/nsh/theme/derived.json

```json
    "oc-tile-hover": {
      "light": "color-mix(in srgb, var(--foreground) 7%, transparent)",
      "dark": "color-mix(in srgb, var(--foreground) 5.5%, transparent)"
    },
```

Regenerate the theme families from `theme/derived.json` in the verification batch.

## packages/nsh/DOCUMENTATION.md

```markdown
| Workflow start screens | `chat/workflows/WorkflowsStartScreens.tsx` | `src/ui/workflows-start-screens.tsx`: the empty screen with three localized presets and the enable screen with managed, saving and failure states | The host supplies enterprise policy, settings persistence and the enabled-state setter. Native buttons have no HTML form `type`. The React fixture renders managed policy separately because its store is global. No React tests target this module. |
```

## Lifted props

| Prop | React source | Default |
|---|---|---|
| `allowedByPolicy` | `@/stores/useEnterprisePolicyStore`, `state.workflows.enabled` | `true`, matching the store's initial policy |
| `updateDesktopSettings` | `@/lib/persistence` | An absent writer is treated as a failed save |
| `setAgentWorkflowToolEnabled` | `@/stores/useUIStore` | An absent setter leaves settings state with the host |

## Needs from other units

`ScrollableOverlay` needs its thumb on the physical right in RTL to match the React overlay and the existing right-side gutter. The port uses the landed scroller unchanged.

## Fixture states

Capture `workflows-start-screens-managed` separately in both runtimes; React cannot render two values from its global policy store at once. The base capture uses Ukrainian and includes a narrow scroller and a right-to-left frame. `interactions.json` enters the pending, failed and successfully enabled states through the actual button.

The reference records the real empty-screen callback value on the frame. Failed HTTP responses and rejected fetches both resolve to the same settings failure in React persistence; the native fixture supplies that resolved result. The native adapter also accepts a rejecting writer, whose error detail is shown if provided.

Web, Electron, hosted mobile and Capacitor keep the existing React screens. VS Code has no Workflows panel. The native port adds no transport or policy enforcement of its own.
