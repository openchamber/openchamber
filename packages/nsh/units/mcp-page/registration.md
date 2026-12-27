# MCP page registration

## packages/nsh/harness/Harness.tsx

```tsx
import { McpPageFixture } from "./fixtures/mcp-page";
  ["mcp-page", McpPageFixture],
```

## packages/nsh/reference/react/fixtures/index.ts

```ts
import { McpPageFixture } from "./mcp-page";
  ["mcp-page", McpPageFixture],
```

## packages/nsh/ui-units.json

```json
    "components/sections/mcp/McpPage.tsx": {
      "module": "src/ui/mcp-page.tsx",
      "exports": { "McpPage": "McpPage" }
    },
```

## packages/nsh/src/ui/icons/names.json

```json
  "clipboard",
  "file-code",
  "terminal",
  "user-3",
```

## packages/nsh/src/ui/icons/index.ts

```ts
import icon_clipboard from "./clipboard.svg";
import icon_file_code from "./file-code.svg";
import icon_terminal from "./terminal.svg";
import icon_user_3 from "./user-3.svg";
  "clipboard": icon_clipboard,
  "file-code": icon_file_code,
  "terminal": icon_terminal,
  "user-3": icon_user_3,
```

## packages/nsh/DOCUMENTATION.md

```md
| McpPage | `components/sections/mcp/McpPage.tsx` | `src/ui/mcp-page.tsx`: MCP configuration, transport, advanced fields, connection actions, import and removal | The host supplies the selected server and directory, config mutations, runtime status, OAuth reconnect and import. |
```

## Lifted props

- `server`, `directory`, `runtimeKey`, `hasCheckout`, `isRemoteDirectory`, and `names` are the selection, target and catalog values read by the React page.
- `mutations`, `onBack` and `onCreated` correspond to the MCP config store writes and selection changes.
- `runtime`, `refreshStatus` and `changeConnection` carry the policy and runtime store results and actions.
- `captureDraft` is React's `captureDraftGuard` for the draft being created. `grid` is the list the page shows while no server is selected.
- `automaticReconnectAllowed` and `skipReconnect` are the host's inputs for the saved OAuth reconnect hook.
- `importDraft` wraps the React import parser and draft merger; `readClipboard` optionally overrides the native clipboard.

## Needs from other units

The page imports the assigned settings, grid, command editor and OAuth units. Its automatic reconnect gate, connect action and sign-in view need the host's OAuth runtime wiring.

## Remaining coverage

The tests cover the connected and failed action choices, disabling a server before it is saved, the advanced URL and the delete payload. The `echo` state ports `McpPage.test.tsx`: a catalog echo during and after an in-flight save keeps the newer draft, and a different selection replaces it; both fixtures hold the write and echo the catalog through their own buttons (React through `useMcpConfigStore`). They do not yet exercise the full OAuth method picker and browser callback, reconnect after a credential is saved, intentional disconnect, or a dropped OAuth status read. The native import fixture only supplies a failed parser result. Portal focus, translated copy and the complete cross-runtime layout have not been verified.
