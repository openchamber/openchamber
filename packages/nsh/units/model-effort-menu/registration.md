# Model effort menu registration

## `packages/nsh/harness/Harness.tsx`

```tsx
import { ModelEffortMenuFixture } from "./fixtures/model-effort-menu";

  ["model-effort-menu", ModelEffortMenuFixture],
```

## `packages/nsh/reference/react/fixtures/index.ts`

```ts
import { ModelEffortMenuFixture } from "./model-effort-menu";

  ["model-effort-menu", ModelEffortMenuFixture],
```

## `packages/nsh/ui-units.json`

```json
    "components/multirun/ModelEffortMenu.tsx": {
      "module": "src/ui/model-effort-menu.tsx",
      "exports": {
        "ModelEffortMenu": "ModelEffortMenu"
      }
    },
```

## `packages/nsh/DOCUMENTATION.md`

```markdown
| Model effort menu | `components/multirun/ModelEffortMenu.tsx` | `src/ui/model-effort-menu.tsx`: compact and raised triggers, shared provider catalog, default and explicit choices, hover tooltip | The tooltip follows native focus policy: on macOS it follows the pointer. No React test file for this unit. |
```

## Lifted props

None. The configuration store and variant normalization are already admitted as shared modules. `defaultOpen` sets the initial menu state when a fixture opens it.

## Needs from other units

The native tooltip anchor needs keyboard focus support on macOS to match React's keyboard-triggered tooltip there.

## Fixture

The full fixture draws all frames. The open frame starts through the real React trigger at mount. Pass `state=<frame id>` to either fixture for an isolated interaction. The React fixture also accepts the frame ID as a URL hash. The isolated RTL frame uses the Arabic catalog in both runtimes.

Both fixtures cover an absent provider, an absent model under a known provider, and a known model without variants. Layout assertions require the frames and all expected controls, including the open menu's options and selected mark.
