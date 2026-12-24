# MCP OAuth sign-in registration

## `packages/nsh/harness/Harness.tsx`

```tsx
import { McpOAuthSignInFixture } from "./fixtures/mcp-o-auth-sign-in";

  ["mcp-o-auth-sign-in", McpOAuthSignInFixture],
```

## `packages/nsh/reference/react/fixtures/index.ts`

```tsx
import { McpOAuthSignInFixture } from "./mcp-o-auth-sign-in";

  ["mcp-o-auth-sign-in", McpOAuthSignInFixture],
```

## `packages/nsh/ui-units.json`

```json
    "components/sections/mcp/McpOAuthSignIn.tsx": {
      "module": "src/ui/mcp-o-auth-sign-in.tsx",
      "exports": {
        "McpOAuthSignIn": "McpOAuthSignIn"
      }
    },
```

## `packages/nsh/DOCUMENTATION.md`

```markdown
| MCP OAuth sign-in | `packages/ui/src/components/sections/mcp/McpOAuthSignIn.tsx` | `src/ui/mcp-o-auth-sign-in.tsx` | Integration lookup and retries come from React's `useMcpOAuthIntegration` unless the caller passes `integration`. `ProviderOAuthMethods` owns the OAuth controls and flow. |
```

## Lifted props

- `integration`: the result of `useMcpOAuthIntegration.ts`, scoped to the current runtime, server name and directory. Clear it when changing scope or starting a new lookup. Omitted, the unit loads it itself through that hook. `null` leaves the sign-in absent.
- `integrationUnavailable`: the same hook's terminal `onUnavailable` notification. Set it when the lookup gives up or finds an MCP registration without OAuth methods. Leave it false or omitted while loading, and clear it before retrying. The unit calls `onUnavailable` once when this result becomes terminal for a scope.

`mcpOAuthIntegration.ts` is already admitted. The unit uses its registration match and OAuth method filter unchanged. The React fixture seeds the OpenCode client's integration list by directory so the real hook and component render the reference.

## Needs from other units

`provider-o-auth-methods` was pending at port time. The MCP fixture shares its OAuth method controls with that unit. It needs the React props and an optional `testID` on the root, with IDs scoped to the child method: `${testID}-${method.id}` for the row, and `-start`, `-continue`, `-cancel`, `-error`, and `-field-${field.key}` on its corresponding controls and validation message. The React fixture tags those same nodes after the lookup and after interactions.

`McpOAuthSignIn` has no disabled prop or own controls. OAuth transport, authorization and code submission, busy/disabled controls, and a failed OAuth attempt with retry are tested by the provider unit. `McpPage.*.test.tsx` also covers the MCP page's status and reconnect logic; those tests belong to the page. The wrapper fixture checks their shared single-method auto-start and multiple-method choice contracts.
