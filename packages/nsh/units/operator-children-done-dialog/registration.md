# Operator children done dialog

## `packages/nsh/harness/Harness.tsx`

```tsx
import { OperatorChildrenDoneDialogFixture } from "./fixtures/operator-children-done-dialog";
  ["operator-children-done-dialog", OperatorChildrenDoneDialogFixture],
```

## `packages/nsh/reference/react/fixtures/index.ts`

```ts
import { OperatorChildrenDoneDialogFixture } from "./operator-children-done-dialog";
  ["operator-children-done-dialog", OperatorChildrenDoneDialogFixture],
```

## `packages/nsh/ui-units.json`

```json
    "components/session/OperatorChildrenDoneDialog.tsx": {
      "module": "src/ui/operator-children-done-dialog.tsx",
      "exports": {
        "OperatorChildrenDoneDialog": "OperatorChildrenDoneDialog"
      }
    },
```

## `packages/nsh/DOCUMENTATION.md`

```markdown
| Operator children done dialog | `session/OperatorChildrenDoneDialog.tsx` | `src/ui/operator-children-done-dialog.tsx` | The owner supplies the pending question, answer callback and sheet decision. The shared native dialog supplies its close button and motion. NSH has no `listitem` role. |
```

## Lifted props

- `question`: the pending question's `titles` from `getOperatorChildrenDoneQuestion` and `subscribeOperatorChildrenDoneQuestion` in `sync/operator-children-done.ts`. Missing or `null` keeps the dialog closed.
- `answerOperatorChildrenDoneQuestion`: the answer function in `sync/operator-children-done.ts`. The owner clears `question` when it accepts `finish`, `stop` or `cancel`. If omitted, no answer is sent.
- `sheet`: the result of `useDeviceInfo().isMobile && !useTabletLayout().enabled` from `lib/device.ts`, used by React's shared dialog for this caller. Missing uses the centered dialog.

## Needs from other units

- The shared `DialogContent` close button needs a localized accessible label and a test ID. The port uses the existing `Close` button. Press is covered by label headlessly, and Tab followed by Enter reaches it in the paired interaction.
- The shared dialog owns the panel animation and sheet typography. Its fade and its sheet description metrics differ from the React dialog's responsive CSS.

## Verification

Both fixtures show one question at a time. Select the full state ID with `?state=<id>` or `#<id>` on the React reference and `host.params.state` in NSH. Use each state's `width` and `height` as the viewport; the default state is `operator-children-done-dialog-single`. React opens the real pending question from seeded sessions and activity. Its stores are restored before any choice can act on a session.

The React fixture preserves the close button's accessible name as `aria-label` and hides its already clipped label span. This keeps the layout dump from counting screen-reader-only text as visible popup text.

Finish starts with keyboard focus. Tab reaches Stop and then Close in the single-question state, and wraps to Finish. Return and Space activate the focused button. Escape, a press on Close, and a press outside the popup each cancel. The base actions have no disabled state; with no question, none of the controls is present. The floating backdrop is tested headlessly with a press near its corner because a center press would hit the popup.

The React component has no colocated tests. `sync/operator-children-done.test.ts` tests selection of active operator children in the owning sync module; NSH receives the resulting titles and tests their order, count and fallback label without duplicating selection.

`canStop={false}` leaves out the stop button, for a host that cannot stop sessions; Finish and closing the dialog (Cancel) stay. Omitted, the dialog offers all three choices as React's does.
