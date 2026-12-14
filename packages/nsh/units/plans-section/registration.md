# plans-section registration

## packages/nsh/harness/Harness.tsx

```tsx
import { PlanProgressLabelFixture } from "./fixtures/plans-section";
  ["plans-section", PlanProgressLabelFixture],
```

## packages/nsh/reference/react/fixtures/index.ts

```ts
import { PlanProgressLabelFixture } from "./plans-section";
  ["plans-section", PlanProgressLabelFixture],
```

## packages/nsh/ui-units.json

```json
    "components/session/project-context/PlansSection.tsx": {
      "module": "src/ui/plans-section.tsx",
      "exports": {
        "PlanProgressLabel": "PlanProgressLabel",
        "PlansSection": "PlansSection"
      }
    },
```

## packages/nsh/src/ui/icons/names.json

```json
  "pushpin-2-fill",
  "upload-2",
```

## packages/nsh/src/ui/icons/index.ts

```ts
import icon_pushpin_2_fill from "./pushpin-2-fill.svg";
import icon_upload_2 from "./upload-2.svg";
  "pushpin-2-fill": icon_pushpin_2_fill,
  "upload-2": icon_upload_2,
```

## packages/nsh/DOCUMENTATION.md

```md
| Plans section | `session/project-context/PlansSection.tsx` | `src/ui/plans-section.tsx`: scoped list, search, pin, creation, import, progress, and refresh while the window is active | The caller supplies project-context store operations, the native file picker and parsed contents, move/delete actions and pending-delete IDs. |
```

## Lifted props

| Prop | React source |
|---|---|
| `createPlan`, `refreshPlans`, `updateError` | `useProjectContextStore.createPlan`, `load`, and the displayed owner's `getEntry(projectRef).error` |
| `readPlanImport` | `requestFileAccess`, the platform reader, and `parsePlanMarkdown`. The adapter returns a parsed title and body, an empty file, cancellation, or the read failure and its detail. |
| `titleMaxLength` | `PROJECT_PLAN_TITLE_MAX_LENGTH`; the fallback is the React limit. |
| `planActions`, `movingPlanId` | `usePlanActions(projectRef, onPlanMoved)` supplies each row's menu items and the move in progress. The caller binds the supplied `onPlanMoved` when deriving these actions. |
| `pendingPlanIds` | `usePendingKnowledgeDeletes`, scoped to the displayed project's plans |

Date formatting uses NSH's locale-aware formatter with React's date and time options. The three canonical project-id cases use the shared `createProjectIdFromPath` on the trimmed owner path.

## Keyboard and accessibility

- Create by pressing Enter in the title field or activating Create plan. The composer owns focus, disables Add until there is a title, and restores the draft after failure.
- Import plan from file is a button, also activated by Enter or Space. Focus stays on the control after the platform picker returns; the control is disabled while it reads.
- The title button opens the exact project plan. The selected plan carries selection on its row. NSH has no list-item role, so the row is a group under the list.
- The pin button is a labelled pressed toggle. On hover or keyboard-visible focus it trades places visually with the date; touch shows actions inline. Shift+F10 opens the row's context menu; the touch menu button offers the same actions. The action unit owns item navigation and focus return.
- The completed check has the translated accessible name for Done; partial progress has its count and tooltip.

## Needs from other units

- `knowledge-composer`: `KnowledgeComposer` with its React props and the `testID` prefix on the root, `-input` and `-add` controls.
- `knowledge-actions`: `KnowledgePinToggle`, `KnowledgeMenu`, `KnowledgeRowContextMenu`, and `KnowledgeMenuItem`. The first two accept a test ID for the native button. The context-menu wrapper retains the supplied row's test ID and children.

## Fixture notes

Each section has a distinct project draft key. The React fixture renders the real `PlansSection` and seeds its store actions. It supplies a File through the component's actual upload input; both fixtures cover a valid file, an empty file, a read error and a read in progress. Neither fixture needs a real project or file picker.
