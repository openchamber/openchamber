# Action grants

The supervisor owns one `Issuer` per private profile under the same writer
as authentication, event registration and cancellation. `open(profile)` starts
with no grants. Only a trusted new dispatch calls `refresh(scope)`. A policy
lookup cannot do so. Require `.Allowed` and call `lookup` before admission.
Retain the original `ocauthority.Lease` through all work for that dispatch.
Before each effect and after each wait, check `current_snapshot` on a fresh
lookup. Keep the writer through the effect's admission. Release it around
upstream reads. A refused or missing observation ends this attempt.

Each event carries a unique dispatch ID for the exact operation, including
the selected resource, arguments and destination. The receiving handler
must use only that operation. Two actions on different call IDs can have
the same ten scope fields. Finish or revoke the first dispatch before
admitting another for that scope. Never refresh an old lease after failure.

Revoke affected scopes under the writer on **every** change in authority,
settings, trust, target membership, call lifetime, process, queue or task,
including removal and reinstatement between two reads. A failed observation
invalidates the in-memory binding. An unobserved interruption requires
retiring the issuer. If the supervisor cannot serialize all changes or
observe continuity, leave the issuer closed. No grant survives restart.

## Host adapter

The base package needs `Dep { name: "ocissuer", caps: [.Fs,.Random] }`.
For an authenticated person window also include `domains/ocissuer/ocwindowissuer`
and `Dep { name: "ocwindowissuer", caps: [.Fs,.Random,.Clock], allow_ffi: true }`.
Provide `ocwindowissuer.Account(profile, bearer)` only in the trusted process
with `ocprincipal.Native`, `ocprincipal.Policy`, `oclivemembers.Source`,
`ocwindowissuer.Events` and `ocwindowissuer.Core`. The adapter rechecks the
account credential, lease epoch, live members head and supervisor generation.
Never put credentials, event contents or resource keys on the policy channel.
`ochandoff.Reader` can use `lookup` and `lookup_all` while holding the writer.

`Events.current()` returns independent evidence for the currently executing
dispatch. It receives no target argument. Record the actual matched method
and route template for a window. Other origins leave both empty. The host
resolves settings, tool enablement, folder trust, isolated space, directory
and current session membership into `policy` under the same lock. Refuse
an unverified GET endpoint, redirects or a changed instance. The operation
must still pass downstream input, storage, lifecycle and resource checks.

| Action | Required host record |
| --- | --- |
| `wait.start`, `wait.stop`, session `wait.list`, `render.page`, `secret.request` | Core execute frame bound to the exact invocation. `Core.current` calls `ochandoff.core_current`. `Core.before` accepts only `Accepted` from the exact fd5 `Before` triple. The frame must be live and tool admission complete. |
| `wait.list`, `wait.delete` | Window snapshot of the whole authorized journal or deletion for the named session. |
| `wait.import` | Recovery owns the checkpoint. Include one project target and each distinct session including guest rows. `count` includes the project. At most 32 entries. Use `lookup_all` and `ocauthority.current_all` on the complete original lease set before commit. |
| `wait.deliver` | Active timer wake with the same token and durable message ID, after fresh archive checks. |
| `render.later`, `render.answer`, `render.deliver` | Window snapshot, live page/draw wait or later page for the answer, and a distinct pending delivery ticket for the queue. |
| `secret.fields`, `secret.answer`, `secret.forget-saved` | Window with a current card for that call. Only answer also accepts a file wait. Forget requires the selected saved name. Never pass a secret value. |
| `schedule.list`, `schedule.status`, `schedule.counts`, `schedule.eligible` | Window, project-scoped collection. Aggregate only after independently checking every included project. |
| `schedule.create`, `schedule.update`, `schedule.delete`, `schedule.run` | Window, current task or validated new definition. Timer runs require enabled tasks. Manual runs can target a paused local task. Resolve the effective model before a run. |
| `schedule.loop.patch`, `schedule.loop.delete` | Window, canonical path, current fingerprint and write decision. Confirm model selection on patch. Lock and recheck the file before writing. |
| `schedule.deliver` | Queue, live task and run ID, original admission receipt, effective model and actual target. Scheduled sends require an enabled task. A recovered receipt alone cannot start delivery. |

The supervisor still needs a live `Events.current()` bridge to its route
dispatcher, fd5 invocation table, journals, pending answers, loop store and
queue. It also needs `oclivemembers.Source` backed by the account runtime
after web exits. Return `None` when those records are unavailable. Empty
or unavailable evidence must never be replaced with a test event.
