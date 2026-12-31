# SDK service host

Create one `ocservicehost.Host.new(profile, root)` per private profile in a
`std.sync.Mutex<Vec<ocservicehost.Host>>` with a single linear slot. Prepare
`profile/guest-data` with mode 0700 before serving. Keep its ancestors, the
package and the trusted launcher immutable while in use. Follow `ocprocess`
descriptor and private-directory rules. Drain the mutex with `into_inner()`
and call `shutdown()` on each host after the workers join.

The GUEST writer owns publication. While holding `guests`, retire old authority
with `revoke()` before replacement or any change to permissions, policy or
targets. Increment `GuestOwner.revision`, commit and `publish` a complete
`Authority` under the same lock. Wait for services to stop before replying.
This first version retires the whole profile on publication. Failed publication
leaves the profile closed. Concurrent readers take locks in this order:

1. `guests`, already held by `service_request` for `catalog(profile, root)`.
2. The service host mutex. Never acquire `guests` inside this mutex. For
   `lease(profile, id, revision, start)`, take `guests` in the adapter first.
   Release both locks before streaming and recheck the epoch before delivery.

`server/service_host.blood` is the server-side layer. Pass the mutexes to a helper
by view before `provide { NativeServiceHost(guests,services) }`. Blood
rejects capturing locally owned mutexes directly. The publisher must keep
the association between the owner revision and the current authority:
every GUEST write, including a socket target change, must invalidate it.

`Snapshot` and `Lease` correspond field for field to the private server
types. `catalog` checks the pinned local bytes and invalidates on mismatch
without process or network effects. Only a new publication restores access.
The writer must also call `revoke()` on a failed refresh or unload. `lease`
returns a private credential for the current authenticated loopback SDK only.
Do not serialize the lease, authorize callbacks with it or log its fields.

Authority comes from the current SDK-validated installation and policy
resolver under the writer lock. Bind the exact store bytes, effective
scope-filtered grants, current public descriptor, manifest and entry digests,
trust, unloaded state, enterprise source decision and verified portable pin.
Missing policy or unverified approvals cannot authorize a launch. Never
construct these values from caller input. A manifest hash does not establish
trust. Until the writer and live policy are connected keep `ClosedServiceHost`.

The installed server publishes direct SDK entries. `ocprocess.start_service`
locks the private data directory, generates the service token and executes
the sibling Bun with the verified package as its working directory. It sets
the SDK variables directly and never supplies CLI password variables.
Only a decimal port on its own line announces readiness. The host checks
both unauthenticated and authenticated loopback health before leasing.
Private adapters with their own pinned executable keep the separate
`ocprocess.start` protocol. Sockets, callbacks, schedules, orphan recovery
and unattended restart are outside this binding.
