# lead-question-card registration

Taken from candidate `a5805575040be53ffb1c6476f1effcba743cde2b`: the unit, its states, both fixtures, the behaviour and snapshot tests and the React references, with their contracts and test ids. Added here: `renderProse` and `renderNoteField` are optional, and without them the card draws React's own parts, `SimpleMarkdownRenderer` (`./markdown-renderer`) and `ShortTextarea` (`./note-field`), with React's props; `interactions.json` plays the candidate's scripted states except the two long-press ones (no touch-hold step). `loop recapture` stores only a resting page, so every state reached by a click, typing or Tab is a unit `lead-question-card-<state>` whose React fixture plays the steps; the tests compare hover and Enter states with the nearest of these.

## packages/nsh/harness/Harness.tsx

```tsx
import { LeadQuestionCardFixture } from "./fixtures/lead-question-card";
```

```tsx
  ["lead-question-card", LeadQuestionCardFixture],
```

## packages/nsh/reference/react/fixtures/index.ts

```ts
import { LeadQuestionCardFixture } from "./lead-question-card";
import { leadQuestionCardUnits } from "../../../src/ui/lead-question-card.states";
```

```ts
  ["lead-question-card", LeadQuestionCardFixture],
  ...leadQuestionCardUnits.map(({ id }) => [id, LeadQuestionCardFixture] as const),
```

## packages/nsh/ui-units.json

```json
    "components/chat/column/LeadQuestionCard.tsx": {
      "module": "src/ui/lead-question-card.tsx",
      "exports": {
        "AnsweredQuestionCard": "AnsweredQuestionCard",
        "LeadQuestionCard": "LeadQuestionCard"
      }
    },
```

## packages/nsh/DOCUMENTATION.md (Units table row)

```md
| LeadQuestionCard (`components/chat/column/LeadQuestionCard.tsx`) | `src/ui/lead-question-card.tsx` | `item` and `draft` take the fields the card reads from `LeadQuestion` / `QuestionDraft`. `renderProse` / `renderNoteField` let a caller draw the prose and the note field (the fixture draws them with `TextView` and a native `Input` until `markdown-renderer` and `note-field` land); absent, the card uses those units as React does. `NoteOnlyButton` is drawn in place (a ghost button disabled while the note is blank). `ensureKitStyles` (the visual kit's stylesheet) has no counterpart. The `<li>` and its `data-lead-question*` attributes are a view with test ids (`ids`). |
```

## Lifted props

None beyond the candidate's optional `renderProse`, `renderNoteField` and `ids`.

## Needs from other units

- `markdown-renderer`: `SimpleMarkdownRenderer` with React's `content`, `class` and `enableFileReferences`.
- `note-field`: `ShortTextarea` taking the `Textarea` unit's props plus `autoFocus`.
