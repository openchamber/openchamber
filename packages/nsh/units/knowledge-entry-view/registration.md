# Registration

## packages/nsh/harness/Harness.tsx

```tsx
import { KnowledgeEntryViewFixture } from "./fixtures/knowledge-entry-view";
  ["knowledge-entry-view", KnowledgeEntryViewFixture],
```

## packages/nsh/reference/react/fixtures/index.ts

```ts
import { KnowledgeEntryViewFixture } from "./knowledge-entry-view";
  ["knowledge-entry-view", KnowledgeEntryViewFixture],
```

## packages/nsh/ui-units.json

```json
    "components/session/project-context/KnowledgeEntryView.tsx": {
      "module": "src/ui/knowledge-entry-view.tsx",
      "exports": {
        "KnowledgeBackButton": "KnowledgeBackButton",
        "KnowledgeEntryView": "KnowledgeEntryView"
      }
    },
```

## packages/nsh/DOCUMENTATION.md

```md
| Knowledge entry view | `components/session/project-context/KnowledgeEntryView.tsx` | `src/ui/knowledge-entry-view.tsx`: entry shell and Back button | Escape uses a focus-scoped native binding. Native editors and focused child bindings keep their own keys; NSH does not expose React's composition flag or a bubbling `preventDefault()` call. Restoring the list's scroll and focus belongs to the caller. |
```

## Lifted props

None. `knowledgeRowStyle.ts` supplies a static class string to this component;
its button geometry and colors are expressed with native classes. Neither
component reads a store. The caller supplies the translated Back label.

## Needs from other units

None. The existing tooltip and `arrow-left-s` icon are used as shipped.

## Behavior coverage

`KnowledgeEntryView.tsx` has no tests of its own. The panel tests exercise opening
a note, invoking Back and restoring the list. The NSH fixture checks that Back
calls the owner once and lets it replace the entry with the list. The scroll
position and focus of that list are the panel's responsibility.

Open tooltip states are reached by hovering or tabbing to the real button, as
described in `interactions.json`. Its step format has no touch hold; the behavior
test drives the touch and release separately.

The React fixture uses a kept-mounted portal inside the capture root so the real
tooltip enters the dump and can still unmount from its original DOM parent.
