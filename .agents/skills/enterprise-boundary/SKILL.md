---
name: enterprise-boundary
description: "Use when a change sends conversation content somewhere other than the session's OpenCode provider or this machine, opens a way into this machine (listening address, tunnel, relay, pairing, share link), adds a way to enter model providers, keys or endpoints, reports usage, or touches enterprise mode, the policy file or `enterprise-mode.ts`."
---

# Enterprise Boundary

Enterprise mode is an administrator's promise: conversation content reaches only the model providers configured in OpenCode, and nothing opens this machine to others without the administrator's say. The user is not trusted to keep the promise; they may edit their environment, Settings, or install the npm server themselves. Every feature either keeps the promise by construction or answers to the mode.

Policy resolution lives in `packages/web/server/lib/enterprise-mode.ts`, its invariants in `packages/web/server/lib/DOCUMENTATION.md` and the public promise in *Enterprise mode* in `packages/docs/content/docs/security.mdx`.

## Classify The Change

Apply the policy at each changed crossing or listener.

| Class | What it is | Behavior outside enterprise mode | In enterprise mode |
|---|---|---|---|
| **Egress** | Conversation content (messages, turn excerpts, file contents, model output, session names, speech) leaves for any destination other than the session's OpenCode provider or this machine | Off until the user turns it on | Off, unless the administrator pins an in-house destination or the destination is this machine |
| **Metadata egress** | A message leaves without content (a push notification, a status ping) | As designed | Content stripped: generic text, no message text, no session name |
| **Exposure** | Another machine can reach this server or its data: a non-loopback listener, tunnel, relay, pairing candidate, share link | As designed, behind UI auth | Loopback only, unless the administrator allows network access; relay only on a pinned self-hosted endpoint; public tunnels off |
| **Provider entry** | The app adds a model provider, key, endpoint or custom provider | As designed | Refused; removing or switching existing accounts stays allowed. OpenCode's `provider.use` policy is the real lock |
| **Telemetry** | Usage or install identifiers are reported | As designed | The essential function stays (security update checks); usage and identifiers are dropped |

Inside the boundary, with no gate: work that reaches only the session's provider through OpenCode, work that stays on this machine, and the small model on the user's own provider (never another connected one). A user-initiated action toward a service the user connected themselves (GitHub, Linear) sits outside the mode today; when such an action carries conversation content, raise it with the maintainer.

Apply settled classifications directly. Resolve a new policy exception, ambiguous crossing or new in-house pin with the maintainer before enabling it.

## Enforce At The Boundary

- **Server-side, at the point that performs the crossing.** Read `isEnterpriseMode()` or `readEnterprisePolicy()` at use time, in the route, job or runtime that sends or listens. UI hiding is courtesy; the refusal lives where the request is served. Answer refusals with 403 and `code: 'enterprise_mode'` where the neighbouring routes do.
- **Every entry point.** The web server serves web, desktop (in-process or via the desktop server service) and mobile; the CLI and `--host` reach the same `main()`; the Electron main process decides what to bind before the server starts; the VS Code extension host runs no OpenChamber server and bundles the policy from `enterprise-mode.ts` for the parts it owns (`packages/vscode/src/DOCUMENTATION.md`). Enforce the same policy wherever the crossing exists, including entry points that bypass the UI.
- **Fail closed.** An unreadable policy keeps the mode on, pins nothing and allows nothing. A pinned value that fails validation counts as unset.

## Admin Knobs

When teams plausibly need the feature on their own infrastructure (Jev on an in-house endpoint, a self-hosted relay, network access inside a closed network), a pin beats a plain off. A new knob gets:

1. Add the key to `policyFileSchema` and resolve it in `readEnterprisePolicy`. Where an environment option applies, it cannot override a file enabling enterprise mode. Agent limits are file-only even when the mode is off.
2. Validation in the consumer, with an invalid value treated as unset.
3. Secrets kept on the server: `publicEnterprisePolicy` carries only what the UI must show.
4. Update `EnterprisePolicy` in the source and cover file, environment, both and a broken file in `enterprise-mode.test.js`.

## Walk Every Surface

Check affected entry points including search, pickers, menus, command palette, onboarding and setup links. A link to forbidden setup leaves the user stuck.

Disable blocked actions with a localized reason from `useEnterpriseMode`, `useEnterprisePolicyStore` or `useJevBlockedByEnterprise`. Hide pages with nothing usable, such as Routing without a pinned Jev. Keep permitted actions available.

## Record And Prove

- Document changed enforcement in the owning module’s `DOCUMENTATION.md` and changed public restrictions in *What changes* in `security.mdx` for every locale under `packages/docs/content/docs/`.
- Test the refusal with the mode on and the normal path with it off, at the enforcement point. Inject the policy through the `options` argument or set the variable inside the test; `packages/web/vitest.config.ts` clears the enterprise variables so a developer's shell cannot flip a suite.
- For a process boundary, test in an isolated network. Start the server with the mode on and the crossing requested (for example `--lan`), and watch it refuse. Allow the crossing inside the test network and check that it works. Keep the real host's access policy intact.
