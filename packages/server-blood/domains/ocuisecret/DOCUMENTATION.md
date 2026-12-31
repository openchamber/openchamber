# UI password binding

The host resolves the profile directory and passes the original UI password.
`readBindingLocked` borrows the validated profile directory from `ocpasskey`,
which holds `storesTurn`. Hold that same lock through the store read. `readBinding`
opens the directory for a standalone read. Both fail on missing
or unsafe input. Never turn failure into a disabled password or call the
mutating passkey runtime to check status.

The server checks a session on every request, on its event loop. Dispatch holds
the profile lock while it waits for OpenCode, so `verifySession`, `pushGrant`,
`issueSession` and `readBinding` take no lock. They need none: the key appears
by a link, every other change is one rename, and a pending reset journal
refuses. `revokeSession` adds to a list and takes turns on `.ui-logouts.lock`,
which stays in the profile. A session is refused from the rename on.

`storesTurn` locks `.ui-passkeys.lock`, which covers the signing key and the
passkey store and stays in the profile. It is separate from the profile lock,
so signing out everywhere works during an archive.

Only an authorized Register may call `ensureBindingLocked`. Borrow the same
validated directory under `storesTurn` through the store read and write.
Use `readBindingLocked` for ordinary reads. Both locked functions
skip lock acquisition. Fail with 503 on any error or store binding mismatch
before modifying the store. Never call a standalone wrapper while locked.

`ensureBinding` is the standalone wrapper for explicit first use in an
existing profile directory. It waits for the same lock. Initialization
refuses to replace a lost secret alongside a passkey store and publishes a
synced 0600 file with a no-replace hard link.
The web writer does not take this lock. Share profiles sequentially across
runtimes, never with concurrent web writes.

A nonempty `OPENCODE_JWT_SECRET` supplies the exact UTF-8 key, without
trimming. Otherwise accept only the web-generated lowercase 64-digit hex
format after trimming, not arbitrary hand-written file keys. Reject linked,
foreign-owned or group/world-accessible files. Limits: 4 KiB file, 128 KiB
override, 1 MiB password. ICU supplies NFC and whitespace properties.
`std.sys.Random` supplies 32 bytes from the OS. OpenSSL 3 libcrypto computes
HMAC-SHA256 over the normalized, trimmed UTF-8 password with the literal key
text and SHA-256 over the exact journal and store bytes.

## Global reset

The host authenticates the request and holds its session barrier. Under one
nonblocking `storesTurn`, `ocpasskey` validates the old store,
counts the keys and supplies `rotateLocked` with the expected binding and a
pure `str -> str` serializer for a fresh empty store. An empty expected value
is valid only if both files are absent. An environment override forbids reset.

The 0600 `.ui-reset.json` journal contains the SHA-256 checksum of its JSON
payload, a newline and the payload. It records both bindings, the exact old
store bytes and hashes of both store versions. It contains sensitive data.
Sync the staged files, publish and sync the journal, replace and sync the
store, then rename `jwt-secret`. That last rename commits the rotation.
`recoverLocked` compares the actual binding and store bytes under the lock.
The old generation restores the previous store or its absence. The new
generation accepts only the new store. Unknown combinations keep the journal
and fail closed. Only startup and authorized writes may run recovery.
`requireReadyLocked` refuses any pending journal without modifying it.
Both binding APIs, including the standalone wrappers, enforce this guard.

`Refused` precedes writes. `Restored` confirms the old generation and store.
`Committed` means the new generation is active despite an error. `Uncertain`
means the state could not be established. None is success. For the latter
two the host must invalidate old access before releasing the barrier and
keep access closed on uncertainty until successful recovery.
