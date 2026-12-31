# Worker placement

`ocplacement` verifies the explicit placement of a workflow or Squad worker. It has no capabilities. The run owner holds approvals, the immutable prompt and the task or phase fence. The machine owns pending starts, prompt deduplication and admission receipts. Follow-ups, cancellation transport, resource locks, timers and result delivery belong to the host.

## Inputs

Build `Scope` from current authenticated run state after CALL. Bind `owner` to the principal and runtime, `run` and `key` to the current worker, `request_id` to this attempt and the exact immutable input. Generate a fresh request ID unique across the hub for each new prompt. Machine receipts use hub and request ID alone. Keep the original source checkout and repository identity even if the owner moves. Never derive approvals from the requested fields. A worker cannot grant itself access. A token or inherited descriptor alone does not establish a plugin invocation.

`Approval` authorizes one model and target together. Resolve machine names unambiguously to the approved ID before use. `target` is `local` or a 12-digit lowercase hex ID. Only a user draft can ask for Auto. An empty approved model means the workflow uses the selected machine's defaults. Squad requires an explicit model. Use `pool_` run IDs for Squad only.

Pass one `Machine` per registered candidate. Supply the route, exact offered models, online state and required Squad capability. Legacy free counts and user Auto inclusion do not affect admission. `allowed` requires live policy, both peers allowing agents and directory trust. Unknown access is false. Use fresh Squad status on each admission, including retry. `ready` covers satellite readiness. Provide the verified origin identity and **all** matching project folders. Normalize paths to absolute forward-slash machine paths, without a `/nodes` prefix. Remote placement needs exactly one match. `Ticket.directory` is machine-local.

## Claim and recovery

1. Serialize by runtime, run and worker key. Keep the claim in the same private transaction as the attempt fence. Only use `begin(.None, ...)` for confirmed absence. An unreadable record blocks placement. The checkpoint is a private, byte-exact native format. Do not reserialize it or import web state as a native record.
2. Compare and swap the previous checkpoint and current attempt before acting on `Decision.step`. Only the winning writer may execute `.Start`. Discard stale decisions, including after a failed save. `permits` requires the committed pending record, the original ticket, current scope and fresh selected machine. Check it under the same lock before every admission effect. A false result holds the claim. It cannot authorize a different worker.
3. Use the same ID and exact payload on the same machine. `requireSlot` tracks pending starts for legacy hubs. The receiving machine checks existing receipts before tracking a start. Local SEND requires a separate durable admission proof. After a lost local response, reconcile against that proof before considering another effect.
4. `settle` consumes only the current generation's authenticated outcome. `.Unknown` and restart return `.Reconcile`, which identifies the pinned receipt. It grants no dispatch rights. When the machine is unreachable, keep waiting. Replay only against an idempotent admission service after `permits`. `.Accepted` stores the session and prevents further starts. Store the idle boundary and delivery state in the owning run transaction.
5. A legacy `no_free_slot` response before admission permits a retry on the same target. Use `.Incompatible` only for confirmed pre-admission Squad capability refusals. `.Cancelled` and `.Refused` are terminal. Never infer cancellation from a timeout, a stopped listener or an interrupted connection. Release resources only after independently confirming the worker and any jobs have stopped.

## Evidence and bounds

The native contract rejects an unavailable explicit model even for named machines and missing model inventories. Web candidate lookup can defer that decision to the executor. The native caller gets refusal codes, not per-machine explanatory text. This module does not own the workflow or Squad scheduler.
