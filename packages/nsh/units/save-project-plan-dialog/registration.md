# Save project plan dialog

## `packages/nsh/harness/Harness.tsx`

```tsx
import { SaveProjectPlanDialogFixture } from "./fixtures/save-project-plan-dialog";

  ["save-project-plan-dialog", SaveProjectPlanDialogFixture],
```

## `packages/nsh/reference/react/fixtures/index.ts`

```tsx
import { SaveProjectPlanDialogFixture } from "./save-project-plan-dialog";

  ["save-project-plan-dialog", SaveProjectPlanDialogFixture],
```

## `packages/nsh/ui-units.json`

```json
    "components/session/SaveProjectPlanDialog.tsx": {
      "module": "src/ui/save-project-plan-dialog.tsx",
      "exports": {
        "SaveProjectPlanDialog": "SaveProjectPlanDialog"
      }
    },
```

## `packages/nsh/DOCUMENTATION.md`

```markdown
| Save project plan dialog | `packages/ui/src/components/session/SaveProjectPlanDialog.tsx` | `src/ui/save-project-plan-dialog.tsx`: editable title, scrollable preview and guarded dismissal while saving | Uses the shared dialog's English close-button name and the native preview scroller's keyboard behavior |
```

## Lifted props

None. The caller already supplies save state, the source text, and the save action. React's label-to-input link is the native field's accessible name.

## Needs from other units

- `dialog`: localize the close button name with `dialog.common.actions.close` and expose a test ID for the icon button. This unit uses the shared close control as it is; the headless test presses it by name, and the paired interaction reaches it with Shift+Tab. The shared dialog also owns the focus indicator on that button.
- `input`: the test ID names the field wrapper. The behavior test targets the editor by its accessible name and types through its wrapper. The native field blurs on Return; expose `submitBehavior` so this dialog can keep focus as React does. Return in the field never saves the plan.
- `scrollable-overlay`: the native scroller owns preview scrolling. Chromium can include an overflowing preview in the tab order; the native scroller does not expose a focusable keyboard stop.

## Fixture selection

The default fixture opens the dialog. Select another state by passing its full ID in the NSH `state` host parameter or in the React URL hash. Use the state's width as the viewport width for both lanes. Each fixture mounts one modal at a time so that its backdrop and focus trap do not cover another state's controls. React has no error branch in the dialog; failures are handled by the caller.

The React fixture keeps the close button's real accessible name on the button and hides its screen-reader-only span from the layout dump. The dump would otherwise count the invisible name as visible popup text.
