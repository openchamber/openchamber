# Registration

## packages/nsh/harness/Harness.tsx

```tsx
import { ModelKeySourceFixture } from "./fixtures/model-key-source";
  ["model-key-source", ModelKeySourceFixture],
```

## packages/nsh/reference/react/fixtures/index.ts

```ts
import { ModelKeySourceFixture } from "./model-key-source";
  ["model-key-source", ModelKeySourceFixture],
```

## packages/nsh/ui-units.json

```json
    "components/session/spaces/ModelKeySource.tsx": {
      "module": "src/ui/model-key-source.tsx",
      "exports": {
        "ModelKeySource": "ModelKeySource"
      }
    },
```

## packages/nsh/DOCUMENTATION.md

```markdown
| Model key source | `packages/ui/src/components/session/spaces/ModelKeySource.tsx` | `src/ui/model-key-source.tsx`: custom provider notices, host logins, and API key source selection and entry | The caller supplies `keysLocked`. The shared Select owns the popup and its keyboard bindings; it does not expose React's Ctrl+N/P aliases. |
```

## Lifted props

`keysLocked?: boolean` is the result of `useEnterpriseMode()` from `@/stores/useEnterprisePolicyStore`. The default is `false`, as in the initial React stores. This prop changes the hint under the picker; credential enforcement stays with the host.

## Needs from other units

- `src/ui/select.tsx`: Ctrl+N/P aliases within the open list and a popup minimum width that composes with the measured trigger width. The picker inherits the select's arrow navigation, choice, and dismissal.
- `src/ui/input/input.tsx`: `masked` and `submitBehavior` props forwarding to the native field. The key field uses the native password input and the shared Input's surface and edges. The environment field inherits the shared Input's Return-to-blur behavior.
