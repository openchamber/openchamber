# knowledge-composer registration

### packages/nsh/harness/Harness.tsx

```tsx
import { KnowledgeComposerFixture } from "./fixtures/knowledge-composer";
  ["knowledge-composer", KnowledgeComposerFixture],
```

### packages/nsh/reference/react/fixtures/index.ts

```ts
import { KnowledgeComposerFixture } from "./knowledge-composer";
  ["knowledge-composer", KnowledgeComposerFixture],
```

### packages/nsh/ui-units.json

```json
    "components/session/project-context/KnowledgeComposer.tsx": {
      "module": "src/ui/knowledge-composer.tsx",
      "exports": {
        "KnowledgeComposer": "KnowledgeComposer"
      }
    },
```

### packages/nsh/DOCUMENTATION.md

```md
| Knowledge composer | `session/project-context/KnowledgeComposer.tsx` | `src/ui/knowledge-composer.tsx`: the notes, todos and plans composer: the field (wraps up to 6 lines, or 12 for notes, where Shift+Return starts a new line), the counter from 80 % of the limit, dictation, extra actions and Add, which takes the text and puts it back when the add is refused; Return adds (a new line on a phone in multiline) | The field is NSH's `Input` (always `multiline`; `submitBehavior` for Return, `keymap` for Shift and Alt+Return); `field-sizing-content` and `max-h-[calc(Nlh+…)]` are the input's own growth with `max-h` in points (6 and 12 lines). Mod+Enter on a phone's multiline field and the IME guard have no counterpart (`submitBehavior` decides Return; NSH reports compositions apart). `KNOWLEDGE_ICON_BUTTON_CLASS` is written as its classes. The `oc-surface-elevated oc-raised oc-field` surface is `bg-field-bg` with the field's hairline (`FieldEdges`) and shadows |
```

## Lifted props

| Prop | Stands for | Absent |
|---|---|---|
| `draft?: { text, setText, takeForAdd, fieldKey, panelKey, append }` | `useKnowledgeDraft(projectPath, draftKind)` with `knowledgeFieldKey`, `knowledgePanelKey` and `appendKnowledgeDraft` (`hooks/useKnowledgeDraft.ts`) | A draft of the composer's own that is not saved |
| `emojiPicker?: JSX.Element` | `useEmojiPicker(fieldRef)` (`components/emoji/useEmojiPicker.tsx`) | None |

## Needs from other units

- inline-dictation-button: `InlineDictationButton({ fieldKey, panelKey, onTranscript, disabled, buttonClassName })`.
