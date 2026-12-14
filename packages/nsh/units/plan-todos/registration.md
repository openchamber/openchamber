## `packages/nsh/harness/Harness.tsx`

```tsx
import { PlanTodosFixture } from "./fixtures/plan-todos";
  ["plan-todos", PlanTodosFixture],
```

## `packages/nsh/reference/react/fixtures/index.ts`

```ts
import { PlanTodosFixture } from "./plan-todos";
  ["plan-todos", PlanTodosFixture],
```

## `packages/nsh/ui-units.json`

```json
    "components/session/project-context/PlanTodos.tsx": {
      "module": "src/ui/plan-todos.tsx",
      "exports": {
        "PlanTodos": "PlanTodos"
      }
    },
```

## `packages/nsh/src/ui/icons/names.json`

```json
  "lock",
```

## `packages/nsh/src/ui/icons/index.ts`

```ts
import icon_lock from "./lock.svg";
  "lock": icon_lock,
```

## `packages/nsh/DOCUMENTATION.md`

```markdown
| PlanTodos | `packages/ui/src/components/session/project-context/PlanTodos.tsx` | `src/ui/plan-todos.tsx`: disclosure, progress, completion and reopening, dependency hints and save errors | Project todos and saving come from the caller until the store is admitted. NSH exposes dependency text as an accessibility label and a native tooltip; Chromium's `title` popup lives outside its layout tree. NSH has no `listitem` role. There are no React tests of this module. |
```

## Lifted props

- `todos`: the project-scoped todo array selected from `@/stores/useProjectContextStore` using the result of `resolveProjectContextId` from `@/lib/projectContextApi`. The caller resolves the project and supplies all its todos, including ones under other plans, so cross-plan dependencies work. An absent array draws nothing.
- `saveTodos`: `@/stores/useProjectContextStore`'s save action. The caller owns the optimistic update, authoritative result and rollback. An absent action leaves the input unchanged. A resolved `false` shows the translated save-error toast.

## Verification notes

- The collapsed React frame clicks the real disclosure once at mount. The other frames seed the project-context store, including the missing, loading and error entries. React renders no panel for those entries when there are no linked todos.
- Locked rows still permit completion. Tab reaches the disclosure and checkboxes in order. Enter and Space activate the disclosure; only Space changes a checkbox. The dependency icon is not a tab stop. Its hint follows pointer hover, with no touch shortcut.
- The counter uses ungrouped Latin digits in every locale, as React's string interpolation does.
- Chromium's DOM dump may include the clipped `sr-only` dependency text under the lock ID. NSH exposes the same text to accessibility without drawing a text box. The behavior test checks its accessible name. Pointer hover shows a native tooltip on NSH and the browser's own title tooltip on React, which the DOM dump cannot capture.
