# Account window identity

`resolve(profile, bearer)` verifies an existing direct account grant window. The caller must own
the private profile and its stable parent directories, serialize all client, policy, account
and instance changes under the supervisor writer lock, and hold it through the effect.
Resolve again after releasing the lock. A double read detects changes during admission
but cannot detect an intervening change that was reversed. Invalidate outstanding leases on
every transition, including replacement with the same IDs.

The only credential input is the bearer from the authenticated transport. Never accept
an ID, device, membership list, policy or instance from a request. The trusted registry
is web's `remote-clients.json`, written by `client-auth/account-grant.ts` after owner
verification. This package cannot redeem grants or establish ownership of an imported file.
Use `Dep { name: "ocprincipal", caps: [.Fs,.Clock,.Random], allow_ffi: true }` and link
libsodium. Provide `ocprincipal.Native`, `std.sys.Fs`, `std.sys.Clock` and these two services:

* `Policy.allowed_kinds()` returns current client kinds allowed by `client-auth/client-policy.ts`.
  Return an empty vector on unknown policy. Desktop requires both device and machine access.
* `Host.current(account)` supplies `Live` under the same lock. Read the owner lease from
  `openchamber-account/machine.ts` and the verified head and unrevoked device IDs from
  `keys.members(account)` as in `openchamber-account/live-members.ts`. The heartbeat device list
  does not establish key membership. Bind `instance` to the current supervisor runtime, machine
  and space. Empty space requires proof that this runtime is outside a space. Return `None`
  on missing proof, including after restart. No production runtime binding is supplied here.

The private adapter for `ocpolicy.Clients` is scoped to the verified row and live membership.
`ocpolicy.principal` independently checks person kinds, client ID uniqueness and revocation.
Before returning, `resolve` checks the registry again and rejects a different head, epoch or
instance, lost membership, changed policy or expiry. It does not record transport usage.
The bearer has no issuance epoch. A new admission after a lease epoch change can succeed.
Web checks a browser session's signed epoch separately in `ui-auth/account-session.ts` and
`openchamber-account/server.ts`. Do not convert a session claim to a bearer or use this API
to validate a browser cookie.

## Action authority

These are the web sources to consult under `packages/web/server/lib` for the 23 initial
actions. The principal proves identity only. None of these routes, records or observations
alone issues a grant for the entire scope. Missing authoritative evidence means no access.

| Actions | Evidence to check |
| --- | --- |
| `wait.list`, `wait.start`, `wait.stop` | `openchamber-control/service.ts` and `extension-waits/runtime.ts`: authenticated caller, owning session, selected source and its policy. |
| `wait.import`, `wait.delete`, `wait.deliver` | `extension-waits/runtime.ts` and `builtin-waits.ts`: stored wait and live session ownership, lifecycle event or pending wake. Import needs verified provenance for every session. No public import grant. |
| `render.later`, `render.answer`, `secret.fields`, `secret.answer`, `secret.forget-saved` | `openchamber-control/routes.ts` and `service.ts`: authenticated UI, addressed pending request or project and current access. Check machine routing separately for remote answers. |
| `render.deliver` | `openchamber-control/service.ts`: live originating invocation and pending result. An answer alone cannot prove delivery rights. |
| `schedule.list`, `schedule.status`, `schedule.counts`, `schedule.create`, `schedule.update`, `schedule.delete`, `schedule.run`, `schedule.eligible` | `scheduled-tasks/routes.ts` and `runtime.ts`: UI or authorized control route, project and task ownership, target eligibility, folder trust and applicable execution policy. Status and counts are aggregate reads. |
| `schedule.loop.patch`, `schedule.loop.delete` | `scheduled-tasks/routes.ts` loop-file endpoints and `projects/project-config.ts`: authorized project file change and current loop ownership. |
| `schedule.deliver` | `scheduled-tasks/runtime.ts`, `message-queue/scheduled-provenance.ts` and `scheduled-sends.ts`: current run, queue provenance and destination binding. |
