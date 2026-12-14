# CheckRunList registration

## packages/nsh/harness/Harness.tsx

```tsx
import { CheckRunListFixture } from "./fixtures/check-run-list";
  ["check-run-list", CheckRunListFixture],
```

## packages/nsh/reference/react/fixtures/index.ts

```ts
import { CheckRunListFixture } from "./check-run-list";
  ["check-run-list", CheckRunListFixture],
```

## packages/nsh/ui-units.json

```json
    "components/views/git/CheckRunList.tsx": {
      "module": "src/ui/check-run-list.tsx",
      "exports": {
        "CheckRunList": "CheckRunList"
      }
    },
```

## packages/nsh/src/ui/icons/names.json

```json
  "time",
```

## packages/nsh/src/ui/icons/index.ts

```ts
import icon_time from "./time.svg";
  "time": icon_time,
```

## packages/nsh/DOCUMENTATION.md

```md
| CheckRunList | `components/views/git/CheckRunList.tsx` | `src/ui/check-run-list.tsx`: controlled run and failed-step expansion, status icons, logs and annotations | The run URL opens in the system handler through a native link, which also accepts Space. There are no colocated React tests. |
```

## Lifted props

- `formatElapsedDuration` and `isFailedConclusion` stand for the runtime functions in `components/views/git/checkRunState.ts`. The unit has native defaults with the same results. `expansion` and `formatTimestamp` were already caller props in React.
- `onOpenRun` stands for the browser link's `target="_blank"` navigation. When absent, the native link opens the URL through the system handler using the HTTP and HTTPS capability in `packages/nsh/nsh.json`.

## Needs from other units

None. The Open action uses NSH's native link with the outline button's tokens and dimensions. The shared `Button` has no `asChild` or link role.
