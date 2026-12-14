# Command palette create commands

## packages/nsh/harness/Harness.tsx

```tsx
import { CreateCommandsFixture } from "./fixtures/command-palette-create-commands";

  ["command-palette-create-commands", CreateCommandsFixture],
```

## packages/nsh/reference/react/fixtures/index.ts

```tsx
import { CreateCommandsFixture } from "./command-palette-create-commands";

  ["command-palette-create-commands", CreateCommandsFixture],
```

## packages/nsh/ui-units.json

```json
    "components/ui/commandPaletteCreateCommands.tsx": {
      "module": "src/ui/command-palette-create-commands.tsx",
      "exports": {},
      "values": {
        "createCommands": "createCommands",
        "CommandEntry": "CommandEntry"
      },
      "hand": true
    },
```

## packages/nsh/DOCUMENTATION.md

```markdown
| Command palette create commands | `packages/ui/src/components/ui/commandPaletteCreateCommands.tsx` | `src/ui/command-palette-create-commands.tsx`: `createCommands` supplies the four creation entries and hides New Lead in VS Code | The palette owns the list, shortcut formatting and focus. The caller supplies the runtime flag and the three app actions. The React module has no tests of its own. |
```

## Lifted props

| Prop | React module | When omitted |
|---|---|---|
| `isVSCodeRuntime` | `@/lib/desktop` | `false`, so the list includes New Lead. |
| `createWorktreeSession` | `@/lib/worktreeSessionCreator` | The entry stays visible. The wrapped action has no host callback and returns `undefined`. |
| `openNewWorktreeDialog` | `@/lib/paletteCommands` | The entry stays visible. The wrapped action has no host callback. |
| `openOrToggleLeadDraft` | `@/sync/session-lead` | The entry stays visible outside VS Code. The wrapped action has no host callback. |

## Fixture boundary

The helper returns entry data and an icon. The command controls around them in both fixtures exercise selection through the real shared command list. The selection marker records the entry handed back to the fixture. The React fixture sets the VS Code bootstrap flag while reading that state and uses an open chat draft to avoid starting a real worktree when playing selection steps.
