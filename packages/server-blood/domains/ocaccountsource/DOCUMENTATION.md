# Account source

The native writer supplies `Runtime` and provides `Account(profile)` with
`oclivemembers.Adapter` for `ocprincipal.resolve`. In the server, use
`OwnedAccountSource(profile)` and `OwnedAccountPolicy(config)` from
`server/owned_account.blood` with the supervisor's `owned_runtime_binding()`.
Provide `ocruntimebinding.Wire` and `ocprincipal.Native` at the process root.
Use only a direct account bearer from the authenticated channel. The local
server token, session cookies and a prior grant cannot establish this identity.

The supervisor must control the profile and all its ancestors. Hold its
writer lock through the effect. Compare the live binding generation and
`owned_unlocked_revision()` before and after each admission and after any
yield. Revoke dependent grants on every change or loss of continuity, even
when the files return to the same bytes. Discard observations after a yield.
These reads cannot detect an intervening change that was reversed.

`Runtime.active_api()` returns the canonical enabled account API origin.
The owner is the first earliest sign-in for that API. The lease uses the
private account store, not `liveDeviceIds`. The final millisecond counts.
Missing instance bindings, future heartbeat timestamps, files over 16 MiB,
insecure permissions and unsupported records fail closed. The reader targets
current web stores with integer timestamps, HTTP(S) site URLs and machine
state. It is not a migration or a general web schema validator.

`Runtime.members(account)` must query the live unlocked keys runtime without
refreshing over the network. Only a verified head in the ready or rotating
state qualifies. `Unlocked` binds its projection to the writer generation,
active API, owner, keyspace incarnation and pin. Both lowercase SHA-256
digests cover entire private files, including any final newline, at the
trusted observation. Never recompute them from changed files to reuse an old
observation. They detect changes and cannot prove unlock. A missing runtime
requires `Offline`. No disk file or saved projection replaces the runtime.
