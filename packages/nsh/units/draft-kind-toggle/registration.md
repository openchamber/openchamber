## `packages/nsh/harness/Harness.tsx`

```tsx
import { DraftKindToggleFixture, DraftKindToggleTranslatedFixture, DraftKindToggleVSCodeFixture } from "./fixtures/draft-kind-toggle";
  ["draft-kind-toggle", DraftKindToggleFixture],
  ["draft-kind-toggle-translated", DraftKindToggleTranslatedFixture],
  ["draft-kind-toggle-vscode", DraftKindToggleVSCodeFixture],
```

## `packages/nsh/reference/react/fixtures/index.ts`

```tsx
import { DraftKindToggleFixture, DraftKindToggleTranslatedFixture, DraftKindToggleVSCodeFixture } from "./draft-kind-toggle";
  ["draft-kind-toggle", DraftKindToggleFixture],
  ["draft-kind-toggle-translated", DraftKindToggleTranslatedFixture],
  ["draft-kind-toggle-vscode", DraftKindToggleVSCodeFixture],
```

## `packages/nsh/ui-units.json`

```json
    "components/chat/composer/ui/DraftKindToggle.tsx": {
      "module": "src/ui/draft-kind-toggle.tsx",
      "exports": {
        "DraftKindToggle": "DraftKindToggle"
      }
    },
```

## `packages/nsh/DOCUMENTATION.md`

```markdown
| Draft kind toggle | `packages/ui/src/components/chat/composer/ui/DraftKindToggle.tsx` | `src/ui/draft-kind-toggle.tsx` | NSH uses a native accessibility description for the Lead button and a native tooltip that closes when the pointer leaves its trigger. The host supplies the draft action, a formatted shortcut override and the VS Code flag. There is no colocated React test. |
```

## Lifted props

- `isVSCodeRuntime?: boolean`: the runtime check from `@/lib/desktop`. The controls show when absent.
- `shortcut?: string`: the current formatted binding from `@/lib/shortcuts` and the `useUIStore.shortcutOverrides` value it formats. `undefined` shows the platform's default New Lead binding; `""` omits the shortcut line.
- `setDraftLead?: (lead: boolean) => void`: the action from `@/sync/session-lead`. The host supplies the action for its open draft; without it a press leaves selection unchanged. Selection reads the shared `useSessionUIStore`.

## Needs from other units

The shared tooltip supplies the popup and native hover and focus events. Its popup cannot keep itself open on pointer hover the way Base UI's popup can.

## Fixture states

The `draft-kind-toggle-translated` fixture owns `draft-kind-toggle-arabic`, which starts with Lead selected and the shortcut unassigned. Hover its Lead button to open the Arabic hint. The hidden state uses `draft-kind-toggle-vscode`. These states have separate fixture entries because React reads the draft, shortcut, locale and runtime from page-wide state.

The reference fixture marks the already clipped description as hidden so the layout dump excludes it. The Lead button still references the text through `aria-describedby`. The fixture tags the real tooltip popup in place so Base UI can unmount it when it closes.
