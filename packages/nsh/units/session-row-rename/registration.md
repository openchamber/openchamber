# session-row-rename registration

## packages/nsh/harness/Harness.tsx

```
import { SessionRowRenameFixture } from "./fixtures/session-row-rename";
  ["session-row-rename", SessionRowRenameFixture],
```

## packages/nsh/reference/react/fixtures/index.ts

```
import { SessionRowRenameFixture } from "./session-row-rename";
  ["session-row-rename", SessionRowRenameFixture],
```

## packages/nsh/theme/derived.json

A token for `.oc-selected` (`design-system.css`): the selection painted over the chat's page colour. Add under `tokens`, then run `node theme/codegen.mjs` so `bg-oc-selected` resolves in every theme:

```json
    "oc-selected": { "over": ["var(--interactive-selection)", "var(--oc-chat-background)"] },
```

## packages/nsh/ui-units.json

```json
    "components/session/sidebar/sessions/SessionRowRename.tsx": {
      "module": "src/ui/session-row-rename.tsx",
      "exports": {
        "SessionRowRename": "SessionRowRename"
      }
    },
```

## packages/nsh/DOCUMENTATION.md

```md
| Session row rename | `session/sidebar/sessions/SessionRowRename.tsx`, `rowPlace.ts`, `sessionTreeGeometry.ts` (shared) | `src/ui/session-row-rename.tsx` on the ported input and `session-timeline-row-body`: the tree row and the two-line timeline row with the rename field, save (check, Return) and cancel (cross, Escape), the place mark and the PR mark tinted by its state with its extra count | `formRef` takes the form view; `inputRef` is accepted but not set (the landed `Input` takes no ref). `title` tooltips on the buttons are not ported. A ref icon NSH's icon set lacks is not drawn. The selected look needs the `oc-selected` token above (`.oc-selected` paints the selection over the chat's background and switches `--foreground`; NSH sets the selection's text colour) |
```

## Lifted props

None. The native input owns submit and Escape through `InputEscapeAction`. Escape is scoped to the focused field and suspended during composition. The save and cancel controls expose their names and tooltips.

## Needs from other units

- `session-timeline-row-body` (not written yet): `SessionTimelineRowBody` with React's props (`titleClassName`, `hideMetaOnHoverClass` kept as named in React).
- `input` (`src/ui/input/input.tsx`): a `ref` to the native field, for `inputRef`.

Both fixtures cover a goal in a detailed row without a project, an unnamed machine, a reference without a tint, and isolated autofocus via `state`. The value assertions map the save and cancellation behavior in `sessionRenameKeyboard.test.tsx`, including IME composition and ordinary typing. Browser key repeat and WebKit key-code fallback are handled at the native input boundary, which does not expose a DOM `KeyboardEvent`.
