## packages/nsh/harness/Harness.tsx

```tsx
import { ClaudeCodeSignInFixture } from "./fixtures/claude-code-sign-in";
  ["claude-code-sign-in", ClaudeCodeSignInFixture],
```

## packages/nsh/reference/react/fixtures/index.ts

```ts
import { ClaudeCodeSignInFixture } from "./claude-code-sign-in";
  ["claude-code-sign-in", ClaudeCodeSignInFixture],
```

## packages/nsh/ui-units.json

```json
    "components/sections/usage/ClaudeCodeSignIn.tsx": {
      "module": "src/ui/claude-code-sign-in.tsx",
      "exports": {
        "ClaudeCodeSignIn": "ClaudeCodeSignIn"
      }
    },
```

## packages/nsh/DOCUMENTATION.md

```markdown
| Claude Code sign-in | `packages/ui/src/components/sections/usage/ClaudeCodeSignIn.tsx` | `src/ui/claude-code-sign-in.tsx` | The runtime catalog read and provider-method selection stay with the caller until their packages/ui modules are admitted. Interactive sign-in is owned by `ProviderOAuthMethods`. |
```

## Lifted props

- `lookup`: the resolved result of `@/lib/opencode/integration-catalog` (`peekIntegrationCatalog`, `loadIntegrationCatalog`) and `@/components/sections/providers/providerAuth` (`findIntegrationForProvider`, `getSignInMethods`). The caller uses the ready catalog result, including `hasClaudeConnection` from the admitted `claudeConnection` helper. A refresh failure keeps an existing ready result; an initial failure without a cached result uses `{ state: "failed" }` and shows the CLI command. When omitted, the view is empty, as with a pending uncached read.

## Needs from other units

- `./provider-o-auth-methods` supplies the method labels and Connect buttons, and owns focus, hover, presses, disabled state, and sign-in completion. The Claude wrapper forwards the original `onSignedIn` as `onConnected`. Its behavior tests assert the initial accessible button in both method branches. The child needs stable method label and control IDs and a fixture transport to compare and replay the delegated sign-in interactions in this wrapper.

The React fixture uses the real integration catalog with mocked SDK responses. A cached disconnected result is seeded before the refresh-failure case mounts. `Tagger` tags the existing title, hint and command after the asynchronous read has rendered them.
