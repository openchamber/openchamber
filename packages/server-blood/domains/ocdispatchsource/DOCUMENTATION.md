# Live dispatch observations

One `OwnedHost` owns one `State` under its writer mutex. This index has no
transport or policy authority. Only the trusted writer may pass a frame and
its status. Never decode these calls from a public API, log the frame or
persist the index. The index retains identifiers, scope and channel only.

## Core

`server/owned_dispatch_source.blood` uses the server's `ocdispatchsource`
dependency with `.Fs` and `.Random`. Initialize
`dispatch_source: ocdispatchsource.State = ocdispatchsource.State.new()`.

1. In `core_prepare`, after frame validation and insertion into `executions`,
   use `issuer_bridge_dispatch` with independent policy before opening the
   grant lookup. With the writer held, pass the batch, original frame and
   exact `core_status(call,"Before")` to `owned_dispatch_capture`. Reject
   missing evidence. Keep only the dispatch and revision for comparison.
2. In `core_commit`, rebuild the batch and repeat capture after the unlocked
   membership read, before `owned_current`. Compare dispatch, revision and
   full scope. Keep the final Before at the effect boundary. Never derive new
   grants from `owned_observation`, which already needs an existing grant.
3. Pass the exact Reply status to `reply(execution,session,id,channel,status)`
   once. Immediate results use `.None`. In `core_register`, use `.Some(.Page)`
   for Live, `.Some(.Draw)` for Draw and `.Some(.File)` for File immediately
   after Reply, before clearing input. Only on success install the receiver.
   On failure cancel the provisional wait. If the core already accepted a
   registration and the index rejects it, cancel the core call or stop admission.
4. On every refusal, failed admission, failed session read or lost Before,
   call `terminal(execution,session,id)` under the writer. Refuse does not
   produce a second notification. In `core_terminal` call it before looking
   up the receiver for Cancel or End. Call `reset()` and revoke outstanding
   receivers on Reset, generation loss, EOF or shutdown. Keep one State for
   the writer lifetime. Its 65536 tombstones follow the host execution cap.
5. For answers use `receiver` with the original registration scope and call,
   then verify the exact current receiver, PID, generation, channel and fresh
   Before through `issuer_bridge_answer`. Compare revision after a yield.
   An indexed receiver alone cannot prove the core is still waiting.

## HTTP

After `check_head` authorization and `host_enter`, call `owned_dispatch_begin`
once in `OwnedWorker.handle`. Scope `provide { OwnedDispatch(proof) }` to
that handler alone. Under the writer call `owned_dispatch_current(config,req)`
before and after each unlocked read. Reject missing or changed IDs. The
provider retains a random dispatch ID and a request fingerprint for this
handler only. Never reuse the provider for another request, including an
identical retry. The proof is private and must not enter logs or journals.
Neither HTTP identity nor a core observation establishes account membership.
