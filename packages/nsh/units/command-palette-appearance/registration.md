# Command palette appearance

## `packages/nsh/harness/Harness.tsx`

```tsx
import { CommandPaletteAppearanceFixture } from "./fixtures/command-palette-appearance";
  ["command-palette-appearance", CommandPaletteAppearanceFixture],
```

## `packages/nsh/reference/react/fixtures/index.ts`

```ts
import { CommandPaletteAppearanceFixture } from "./command-palette-appearance";
  ["command-palette-appearance", CommandPaletteAppearanceFixture],
```

## `packages/nsh/ui-units.json`

```json
    "components/ui/commandPaletteAppearance.tsx": {
      "module": "src/ui/command-palette-appearance.tsx",
      "exports": {},
      "values": {
        "appearanceCommands": "appearanceCommands"
      },
      "hand": true
    },
```

## `packages/nsh/DOCUMENTATION.md`

```md
| Command palette appearance | `ui/commandPaletteAppearance.tsx` | `src/ui/command-palette-appearance.tsx`: the two secondary commands, their search text, icons, shortcut IDs and wrapped actions | The host supplies shortcut invocation and reasoning visibility changes; the React command modules require the browser. The command list owns row selection, search and focus. |
```

Both icons are already registered. No theme tokens or shared modules are added.

## Lifted props

The optional third argument to `appearanceCommands(t, run, actions)` supplies the two host actions.

| Prop | React source | Without a host action |
|---|---|---|
| `invokeShortcut` | `@/lib/shortcuts` (`shortcutRegistry.invoke`) | Cycle theme still goes through `run`; it changes no theme, as with an unregistered shortcut. The registry result does not affect selection. |
| `toggleReasoningTraces` | `@/lib/paletteCommands` (`toggleReasoningTraces`) | The command still goes through `run`; there is no visibility change without a host action. |

## Caller contract

The helper returns two descriptors with decorative icons, translated titles and matching search text. Both are secondary, so the full palette only offers them in search results. The palette supplies the applicable shortcut display, filters results and owns the interaction states. Its host supplies the lifted actions to make the entries change appearance. No disabled, loading or error state originates in this helper, and there is no colocated React test.
