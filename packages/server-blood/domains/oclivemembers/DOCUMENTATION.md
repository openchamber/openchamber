# Live account membership

Provide `oclivemembers.Adapter` for `ocprincipal.Host` inside the supervisor writer,
with `std.sys.Clock` and a trusted `oclivemembers.Source`. The dependency needs
`caps: [.Fs,.Clock,.Random], allow_ffi: true` through `ocprincipal`. The caller
still needs `ocprincipal.Native`, `ocprincipal.Policy` and the authenticated bearer
for `ocprincipal.resolve`. A `Live` value grants no action.

## Source contract

Use the running `startServerAccounts` instance in `web/server/lib/account-keys/server.ts`
as the reference for a single profile. Do not start a second account runtime.

* `lease()` reads `accounts.account.lease()`. Map `accountId`, `deviceId`,
  `accessEpoch`, `expiresAt` to `Owner.account`, `device`, `epoch`, `expires_ms`.
  The runtime checks the active API and owner heartbeat. The final millisecond
  counts. `liveDeviceIds` comes from heartbeat and cannot prove key membership.
* `members(account)` uses `await accounts.keys.members(account)` for that exact
  owner. Map `deviceId`, `head.digest` and each `{id, revoked}`. Keep the existing
  account-core unlock, pin and head verification. This local read uses the default
  `fresh=false`. Never pass key material or credentials to the adapter.
  A null result immediately invalidates membership. `accounts.members.onChange`
  alone misses null observations. Re-read on admission even without a notification.
* `binding()` reads the live supervisor generation, local machine ID from
  `readServerId`, and the bound runtime and space from the supervisor registry.
  Empty space requires confirmed execution outside a space. The account lease
  instance ID and the handoff generation alone cannot identify that runtime.

All three reads must be private to the same writer and generation. If a read
yields the writer, discard the attempt. A synchronous source can expose an
immutable observation collected under the writer only until release. Invalidate
it on every source change, including sign-out, null, expiry, process exit and
replacement with the same IDs. Revoke dependent issuer leases on every transition.
The adapter checks owner and binding twice but cannot detect a change reversed
between reads. Never restore observations from disk.

The current native supervisor lacks a verified runtime/space registry and a
writer-scoped account and keys bridge. Web exits before native handoff. Until
the new owner can obtain these proofs independently, return `None` for missing
sources and keep admission closed.
