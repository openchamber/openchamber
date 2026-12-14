# Browser auth prompt registration

## packages/nsh/harness/Harness.tsx

```tsx
import { BrowserAuthPromptFixture } from "./fixtures/browser-auth-prompt";
  ["browser-auth-prompt", BrowserAuthPromptFixture],
```

## packages/nsh/reference/react/fixtures/index.ts

```ts
import { BrowserAuthPromptFixture } from "./browser-auth-prompt";
  ["browser-auth-prompt", BrowserAuthPromptFixture],
```

## packages/nsh/ui-units.json

```json
    "components/browser/BrowserAuthPrompt.tsx": {
      "module": "src/ui/browser-auth-prompt.tsx",
      "exports": {
        "BrowserAuthPrompt": "BrowserAuthPrompt"
      }
    },
```

## packages/nsh/DOCUMENTATION.md

```markdown
| Browser auth prompt | `packages/ui/src/components/browser/BrowserAuthPrompt.tsx` | `src/ui/browser-auth-prompt.tsx`: tab-scoped challenge, masked password, retry, keyboard and pointer submission | The host supplies the active request, response callback and tunnel display URL. Electron webview filtering, queuing and navigation cancellation stay with the host. The inline native dialog has a role and accessible name but no `aria-modal` flag. Browser credential autofill stays with the browser. |
```

## Lifted props

- `request` and `answer` stand for `@/hooks/useBrowserAuthRequests`. With no request the component renders nothing. The browser host supplies the current tab's request and handles its response, including advancing the queue. The original `webview` prop remains type-compatible and optional; NSH does not subscribe to Electron events.
- `displayUrl` stands for the result of `toDisplayUrl` from `@/lib/browser/devTunnel`. When omitted, the title uses the host from `request.url`, with the same fallback to the raw string if it has no host. Supply the original display URL for a tunneled address.

## Needs from other units

- `src/ui/input/input.tsx` does not expose native masking, autofill, or an explicit textbox role. The username uses that unit as shipped. The password uses `nsh/base`'s masked input with that unit's field surface and edge exports, so the password is hidden during native editing.
