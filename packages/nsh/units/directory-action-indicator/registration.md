# directory-action-indicator registration

Taken from candidate `b9a5480980474636fc414bf34396d638167e46f1` with its test and fixture correction `2ee2e68c96a62fc9f9c036309fd81f8091ceefc9`: the unit (its real `action` contract kept), states, both fixtures, the behaviour and snapshot tests and the frozen React references under `units/directory-action-indicator/`. Added here: the fixture's phase table typed with `satisfies` (lint), `interactions.json` for the hover, Escape and Tab cases (the touch-hold cases have no step), and this file.

## packages/nsh/harness/Harness.tsx

The fixture takes `directoryAction` and `terminal` (the terminal store binding) as props: the integrated harness that owns that binding registers it with them; a bare `["directory-action-indicator", DirectoryActionIndicatorFixture]` line would mount it without them.

```tsx
import { DirectoryActionIndicatorFixture } from "./fixtures/directory-action-indicator";
```

```tsx
  ["directory-action-indicator", DirectoryActionIndicatorFixture],
```

## packages/nsh/reference/react/fixtures/index.ts

```ts
import { DirectoryActionIndicatorFixture } from "./directory-action-indicator";
```

```ts
  ["directory-action-indicator", DirectoryActionIndicatorFixture],
```

## packages/nsh/ui-units.json

```json
    "components/session/sidebar/sessions/DirectoryActionIndicator.tsx": {
      "module": "src/ui/directory-action-indicator.tsx",
      "exports": {
        "DirectoryActionIndicator": "DirectoryActionIndicator"
      }
    },
```

## packages/nsh/DOCUMENTATION.md (Units table row)

```md
| DirectoryActionIndicator (`components/session/sidebar/sessions/DirectoryActionIndicator.tsx`) | `src/ui/directory-action-indicator.tsx` | `directory` as in React: the mark reads `useTerminalStore`'s `isActiveProjectActionTab` for the normalized directory. An optional `action: { directory, active }` replaces that read with a bound selector (the fixture's terminal binding and its read counter). `RowMarkTooltip` is drawn in place: a top tooltip after 400 ms on hover that Escape closes, and on touch a 600 ms hold that opens it and closes 1.6 s after release. The mark is not a Tab stop. `data-action-directory` has no counterpart. |
```

## Lifted props

- `action?: { directory: string; active: Accessor<boolean> }` — the result of `useTerminalStore(store => store.sessions.get(normalizeTerminalDirectory(directory)))?.tabs.some(isActiveProjectActionTab)` from a bound store. Absent, the unit reads the admitted `stores/useTerminalStore.ts` itself for `directory`, as React does.

## Needs from other units

- The terminal store binding's owner: the integrated harness entry that passes `directoryAction` and `terminal` to the fixture.
