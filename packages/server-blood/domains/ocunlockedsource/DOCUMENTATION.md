# Unlocked account source

This Linux adapter covers one account and one successful unlock per native
writer generation. The launch owner must already know the active Account API,
owner credential, instance, generation and private profile. It must observe
account changes continuously. If any of these are unavailable, omit `unlock-v1`.
Never infer access from a profile, heartbeat, or an earlier successful read.

The supervisor creates an `AF_UNIX SOCK_STREAM` socketpair before forking.

The source owns the revision and the account lifetime. Discard the pair on lock, revocation, key change or loss of the subscription.

Startup runs the account-core unlock against the existing pin outside the
writer. Only startup may use the owner's Account transport. A pin advance must
be committed by the account writer before a new launch. The observer never
updates the store. A synchronous inotify queue check covers transient file
changes, including a return to the original bytes. Every challenge reads
`members(account)` locally and checks the private files and lease again.
Only the projection and challenge travel over the pair.

After startup, pass the other endpoint as native fd9 exclusively with
`binding-v1` and `unlock-v1`. After `.Owned` and fd6 binding, before workers,
call `owned_unlocked_attach(9, ochandoff.generation())`. Fail startup on false.
Provide `ocruntimebinding.Wire` and `ocunlockedsource.Wire` in main, then
`OwnedUnlocked` as `ocaccountsource.Runtime` under the writer. Compare
generation and `owned_unlocked_revision()` before resolution and after every
yield. Any loss or difference invalidates outstanding grants. A disconnect,
changed projection or binding mismatch permanently retires the channel.
Recovery requires a fresh unlock, generation and pair.
