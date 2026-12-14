# web-search-page registration

### packages/nsh/harness/Harness.tsx

```tsx
import { WebSearchPageFixture } from "./fixtures/web-search-page";
  ["web-search-page", WebSearchPageFixture],
```

### packages/nsh/reference/react/fixtures/index.ts

```ts
import { WebSearchPageFixture } from "./web-search-page";
  ["web-search-page", WebSearchPageFixture],
```

### packages/nsh/ui-units.json

```json
    "components/sections/websearch/WebSearchPage.tsx": {
      "module": "src/ui/web-search-page.tsx",
      "exports": {
        "WebSearchPage": "WebSearchPage"
      }
    },
```

### packages/nsh/DOCUMENTATION.md

```md
| Web search settings | `sections/websearch/WebSearchPage.tsx` | `src/ui/web-search-page.tsx`: provider mode, project overrides, alphabetized provider cards and detail pages, masked keys and provider connection forms | The host owns the Settings scope, state, credential operations and enterprise or machine policy. The UI never reads stored keys. |
```

## Lifted props

- `scope`, `state`, and `host` supply `getWebSearchScopeKey()` and `useWebSearchStore`'s state and operations. The host calls the existing scoped store with its runtime and directory checks, including authoritative load failures, save ordering, selection rollback and credential policy. An absent snapshot is loading; a scope-mismatched failure does not appear under a different project. Mutations are not offered without a host.
- `enterpriseMode` is `useEnterpriseMode()` and `machineLock` is `MachineCredentialLock`. They hide credential entry. Removing a stored key still goes through the original authenticated operation. Environment keys show only the variable name. The adapter remains the security boundary; UI visibility never authorizes a request.
- `projectSelector` passes the resolved Settings target props through to `SettingsProjectSelector`. The original scope continues to distinguish a checkout, machine, and the VS Code runtime.

## Needs from other units

- `settings-project-selector`, `settings-page-layout`, `settings-section`, and `settings-cards` keep the React props. Fixture tests need `testID` passed to the card, Back button, and each chip (`-<mode>`). The card's action menu supplies keyboard and pointer activation for Use.

## Runtime behavior

- Web, Electron, VS Code, hosted mobile and Capacitor keep their existing React page and credential API boundary. Native Shell keeps the same per-runtime restrictions through the adapter; it opens no new provider or network entry point.
- The mode chips and cards are keyboard-activatable and display selected or disabled state. Back leaves the detail. A required field blocks Save until filled; Enter in a field submits the same guarded operation as the button. The password input is masked and cannot write twice while saving. Use and mode changes are blocked when a project sets an override. Remove is available only on a stored credential.
