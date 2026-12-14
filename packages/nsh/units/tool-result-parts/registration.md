# tool-result-parts registration

## packages/nsh/harness/Harness.tsx

```tsx
import { ToolResultPartsFixture } from "./fixtures/tool-result-parts";
```

```tsx
  ["tool-result-parts", ToolResultPartsFixture],
```

## packages/nsh/reference/react/fixtures/index.ts

```ts
import { ToolResultPartsFixture } from "./tool-result-parts";
```

```ts
  ["tool-result-parts", ToolResultPartsFixture],
```

## packages/nsh/ui-units.json

```json
    "components/chat/message/parts/ToolResultParts.tsx": {
      "module": "src/ui/tool-result-parts.tsx",
      "exports": {
        "Warning": "Warning",
        "Field": "Field",
        "QuietAction": "QuietAction",
        "Actions": "Actions",
        "WebLinkRow": "WebLinkRow",
        "SessionLinkRow": "SessionLinkRow",
        "ListRow": "ListRow",
        "List": "List",
        "Section": "Section"
      }
    },
```

## packages/nsh/src/ui/icons/names.json, packages/nsh/src/ui/icons/index.ts

No lines: `code-box`, `chat-3`, `robot-2`, `global` and `external-link` are already registered.

## packages/nsh/DOCUMENTATION.md

```md
| Tool result parts | `chat/message/parts/ToolResultParts.tsx` | `src/ui/tool-result-parts.tsx`: `Warning`, `Field`, `QuietAction`, `Actions`, `WebLinkRow` (on `chat-external-link`), `SessionLinkRow` (disabled without a directory, `robot-2` for a child session, "Untitled session" without a title), `ListRow` (`title` as a tooltip), `List` (empty text, "N more"), `Section` | `RawToggleContext` and `useChatColumnActions().openSession` are props (see Lifted props in `units/tool-result-parts/registration.md`); without `openSession` a press does nothing, since the session UI store is not admitted. `stopPropagation` on pointer down and click has no counterpart: an NSH press does not reach a pressable parent. QuietAction's pointer handlers map to `onMouseEnter`, `onMouseLeave`, `onPressDown`. `inline-flex` is `self-start` |
```

## Lifted props

| Unit export | Prop | Stands for |
|---|---|---|
| `Actions` | `rawToggle?: JSX.Element` | `RawToggleContext` of `components/chat/message/parts/toolResultContext.ts` (not in shared-modules.json). Absent: nothing, as the context's default `null` |
| `SessionLinkRow` | `openSession?: (sessionId: string, directory: string \| null) => void` | `useChatColumnActions().openSession` of `components/chat/chatColumnSession.ts` (not in shared-modules.json). React's default calls `useSessionUIStore.getState().setCurrentSession`, a store that is not admitted, so when absent the press does nothing |

## Needs from other units

- `chat-external-link` (`./chat-external-link`, not written yet): `ChatExternalLink` is used with `href`, `title`, `class`, `testID` and children. React's `onPointerDown` that stops propagation is not passed.
