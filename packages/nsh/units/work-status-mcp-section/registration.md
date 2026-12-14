# work-status-mcp-section registration

### packages/nsh/harness/Harness.tsx

```ts
import { WorkStatusMcpSectionFixture } from "./fixtures/work-status-mcp-section";
  ["work-status-mcp-section", WorkStatusMcpSectionFixture],
```

### packages/nsh/reference/react/fixtures/index.ts

```ts
import { WorkStatusMcpSectionFixture } from "./work-status-mcp-section";
  ["work-status-mcp-section", WorkStatusMcpSectionFixture],
```

### packages/nsh/ui-units.json

```json
    "components/chat/work-status/WorkStatusMcpSection.tsx": {
      "module": "src/ui/work-status-mcp-section.tsx",
      "exports": {
        "WorkStatusMcpSection": "WorkStatusMcpSection"
      }
    },
```

### packages/nsh/DOCUMENTATION.md

```md
| work-status-mcp-section | `components/chat/work-status/WorkStatusMcpSection.tsx` | `src/ui/work-status-mcp-section.tsx` | Shows the connected count and server switches from the current scoped MCP status. Sign in opens OAuth in the row. Failed retries the server. The row stays busy during its mutation and a rejected toggle reports the exception without committing a checked state. |
```

## Lifted props

- `resolvedDirectory`: `useMcpDirectory`'s result. Explicit `null` means that no directory is ready, including before or after a failed draft preparation. An omitted value uses the explicit selected directory. A snapshot from another directory is never drawn.
- `mcpStatus`, `ensureFresh`, `setEnabled`, and `connect`: scoped `useMcpStore` results and actions. The refresh owner includes React's background-network scheduling. The section passes the 60-second max age and silent option and refreshes on selected directory or connection changes. Without a status snapshot there are no rows.
- `touch`: `WorkStatusTouchContext`; false places the switch before the name, true places it after the row action.
- `onPresence`: `PresenceContext` receives `mcp` and whether any scoped rows are present, and false on removal.

## Needs from other units

- `work-status-primitives`: `WorkStatusCollapsibleSection`, `WorkStatusRow`, and `WorkStatusRowAction` with the matching icon node, labels, statuses, children and test IDs. The section disclosure and row actions inherit keyboard Press behavior and focus from those shared controls.
- `mcp-o-auth-sign-in`: `McpOAuthSignIn` owns integration lookup and retry, auto-start, method selection, and the code or browser completion UI. It reports active changes, completion and unavailable status. The section closes the request when folded, the directory changes, or a non-active server exits `needs_auth`; it reconnects only the matching request.
- The React fixture simulates integration API responses for those OAuth cases. The NSH tests assert scoped operations and in-row mount and removal; integration-level interactions need the ported OAuth child's runtime adapter.
