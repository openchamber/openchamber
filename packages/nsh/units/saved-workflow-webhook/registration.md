# saved-workflow-webhook registration

## packages/nsh/harness/Harness.tsx

```tsx
import { SavedWorkflowWebhookFixture } from "./fixtures/saved-workflow-webhook";
  ["saved-workflow-webhook", SavedWorkflowWebhookFixture],
```

## packages/nsh/reference/react/fixtures/index.ts

```ts
import { SavedWorkflowWebhookFixture } from "./saved-workflow-webhook";
  ["saved-workflow-webhook", SavedWorkflowWebhookFixture],
```

## packages/nsh/src/ui/icons/names.json

```json
  "github",
  "key",
  "link",
```

## packages/nsh/src/ui/icons/index.ts

```ts
import icon_github from "./github.svg";
import icon_key from "./key.svg";
import icon_link from "./link.svg";
  "github": icon_github,
  "key": icon_key,
  "link": icon_link,
```

## packages/nsh/ui-units.json

The codemod also re-added entries of other landed units that the base's file lacks; only this unit's entry is listed here.

```json
    "components/chat/workflows/SavedWorkflowWebhook.tsx": {
      "module": "src/ui/saved-workflow-webhook.tsx",
      "exports": {
        "WebhookTriggerLine": "WebhookTriggerLine",
        "WebhookWarning": "WebhookWarning",
        "SavedWorkflowWebhook": "SavedWorkflowWebhook"
      }
    },
```

## packages/nsh/DOCUMENTATION.md

```md
| WebhookTriggerLine, WebhookWarning, SavedWorkflowWebhook | `components/chat/workflows/SavedWorkflowWebhook.tsx` → `src/ui/saved-workflow-webhook.tsx` | The pasted secret's field is a plain `Input`: NSH has no secure text entry and the landed `Input` no `type`, so the draft shows as typed, not as dots. `ButtonTooltip` is `Tooltip` with `sideOffset={6}` (the landed `action-toolbar` does not export `ButtonTooltip`). `oc-tile-inset` is `bg-tile-inset`; `var(--status-*)` colors are `text-status-*`. Copy goes through NSH's `Clipboard` unless `copyText` is given; a refused write shows `terminalView.toast.copyFailed` where React shows `lib/clipboard`'s English error. `dir="auto"` follows from NSH's first-strong paragraph direction; `autoComplete="off"` has no counterpart. The forced read-only policy state is not in the fixture: React reads it from a global store, which would force every state. |
```

## Lifted props

- `webhooksReadOnly?: boolean` on `WebhookTriggerLine` and `WebhookWarning`: `stores/useEnterprisePolicyStore` (`workflows.webhooksReadOnly`). Absent: false, so only `trigger.readOnly` makes it read-only.
- On `SavedWorkflowWebhook` (and passed to its secret field), from `lib/workflows/api` and `lib/workflows/saved` (not in shared-modules.json):
  - `rotateWebhook?: ({ directory, name }) => Promise<{ githubError?: string | null }>` for `rotateWorkflowWebhook`
  - `setWebhookSecret?: ({ directory, name, secret }) => Promise<void>` for `setWorkflowWebhookSecret`
  - `registerWebhookOnGitHub?: ({ directory, name }) => Promise<{ repository: string }>` for `registerWorkflowWebhookOnGitHub`
  - `reloadSavedWorkflows?: (directory) => Promise<void>` for `useSavedWorkflowsStore`'s `load`
  - Absent: the button still confirms and shows busy, then does nothing; no success toast.
- `copyText?: (value) => Promise<{ ok: true } | { ok: false; error: string }>` for `lib/clipboard`'s `copyTextToClipboard`. Absent: NSH's `Clipboard.writeText`.

## Needs from other units

- `input`: a secure (masked) entry for the webhook secret; NSH itself has none yet.
- `action-toolbar`: `ButtonTooltip` with React's props (`label`, `side`, `sideOffset = 6`, `className`).

## Interactions

`interactions.json` shows the secret, opens the delivery log (LTR and RTL) and opens the replace-secret field. Typing a secret is left out because React masks it and NSH cannot. The rotate confirmation is proven in the behavior test only: the React dialog's portal has no tag in this fixture.
