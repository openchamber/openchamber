# saved-workflows-view registration

## packages/nsh/harness/Harness.tsx

```tsx
import { SavedWorkflowsViewFixture } from "./fixtures/saved-workflows-view";
```

```tsx
  ["saved-workflows-view", SavedWorkflowsViewFixture],
```

## packages/nsh/reference/react/fixtures/index.ts

```ts
import { SavedWorkflowsViewFixture } from "./saved-workflows-view";
```

```ts
  ["saved-workflows-view", SavedWorkflowsViewFixture],
```

## packages/nsh/ui-units.json

```json
    "components/chat/workflows/SavedWorkflowsView.tsx": {
      "module": "src/ui/saved-workflows-view.tsx",
      "exports": {
        "SavedWorkflowTriggers": "SavedWorkflowTriggers"
      }
    },
```

## packages/nsh/DOCUMENTATION.md

```md
| Saved workflow triggers | `chat/workflows/SavedWorkflowsView.tsx` | `src/ui/saved-workflows-view.tsx`: `SavedWorkflowTriggers` shows the self-start switch, approval dialog, schedule and event rows, last run, outdated note, and webhook warning and details from `saved-workflow-webhook`. Dates use `src/lib/i18n/intl`. | Writes and reloads use lifted callbacks. The switch uses the native tooltip primitive. See `units/saved-workflows-view/registration.md` for shared control gaps. |
```

## Lifted props

| Prop | Stands for |
|---|---|
| `setSavedWorkflowTriggers?: typeof setSavedWorkflowTriggers` | The result of `lib/workflows/api.setSavedWorkflowTriggers`. The host writes `{ directory, name, enabled, fingerprint }`. With no writer, the approval stays as supplied and the switch shows the existing failure toast without a duplicate description. |
| `loadSavedWorkflows?: (directory: string) => Promise<void>` | The `load` action selected from `lib/workflows/saved`. The host reloads after a successful write and passes the authoritative workflow back via `workflow`. With no loader, the approval remains as supplied until the caller updates it. |

## Fixture and test coverage

- The React fixture calls the real trigger API and reloads the real saved-workflow store against fixture responses. The NSH fixture returns the same results through props and records the full write and reload arguments. A held request exposes the switch's busy state; a rejected request preserves the previous approval and shows the server's reason.
- The matrix covers cron with and without a zone, events, next runs, trigger errors, all last-run outcomes, and missing and broken workflow states. The webhook rows use the real child units, including the empty details and the broken workflow that hides the warning and details. The translated case switches to Arabic through the locale runtime in both fixtures.
- Tab reaches the switch and skips disabled switches; Enter and Space activate it. The confirmation starts on Cancel, Tab advances to Allow and Close, and Cancel, Close or Escape dismiss without writing. A keyboard dismissal restores focus to the switch. Tests assert switch, dialog and button roles, accessible names, checked and disabled states, and the write/reload arguments.
- No React test directly exercises `SavedWorkflowTriggers`. `workflowApprovals.test.tsx` covers run approvals and live run views, which do not render a saved workflow's self-start controls.

## Needs from other units

- `saved-workflow-webhook`: the adjacent unit provides `WebhookTriggerLine`, `WebhookWarning`, and `SavedWorkflowWebhook`. This unit passes their React props through unchanged.
- `action-toolbar` / `tooltip`: `ButtonTooltip` is not exported. The native tooltip covers mouse hover and keyboard focus. Matching React's pointer-specific touch/pen hold and click suppression belongs in the shared tooltip trigger.
- `dialog`: the shared close control has no `testID` or localized label prop. The test uses its accessible role and name and reaches it with Tab.
- React's `title` on the trigger error and last-run line draws a browser tooltip; NSH uses its tooltip primitive for the same text.
