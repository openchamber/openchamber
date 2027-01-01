# UI passkeys

`Runtime` owns WebAuthn challenges and the v1 `ui-passkeys.json` store. Use a single
serialized `Runtime.new(profile, "")` per private canonical profile. Call
`runtime.apply_checked(ctx, op, password)` with the current UI password.
Provide `std.os.Libc`, `ocpasskey.Native`, `ocuisecret.Native` and
`std.sys.Random`. Use the empty password for disabled authentication. Keep the
web writer stopped. A nonblocking exclusive lock on `.ui-passkeys.lock`, taken
with `ocuisecret.storesTurn`, covers recovery, binding checks and writes.
Contention returns 503. The file stays in the profile. The lock of the profile
directory is not used, because an archive holds it while OpenCode answers. Only an authorized local
`Register` initializes a missing secret and store. A changed signing generation
invalidates pending challenges. Keys of another password or session
secret are gone: the store starts a new list under the same user, as the old server did.
Corrupt or unsafe stores fail closed. An I/O error after rename can leave the
new file in place. Never issue a session on a write failure.

The host verifies authority, request origin and trusted proxy provenance before
constructing `Context`. Supply a canonical lowercase HTTP(S) origin with the
effective port, and optionally the canonical settings origin. Only loopback
allows HTTP. Alternate origins must match the request RP. Supply Unix time in
milliseconds. Tunnel and unknown public requests use `Locked`. Only a current,
authorized session may manage credentials. Preserve account provenance.
Keep the web request size, CSRF, session, client and rate-limit gates. Use
`Cache-Control: no-store`. Never log request bodies, secrets or store contents.

On local logout, remove the cookie's registration grants and call
`runtime.cancel_registration(request_id)` for each under the runtime lock.
This idempotent operation frees the pending slot without I/O. It leaves
authentication requests and other cookies' registration grants alone.

| Web route | Operation |
| --- | --- |
| GET /auth/passkey/status | `ocpasskey.status_readonly(profile, password, ctx)` |
| POST /auth/passkey/register/options | Register(label) |
| POST /auth/passkey/register/verify | Confirm(body) |
| POST /auth/passkey/authenticate/options | Authenticate |
| POST /auth/passkey/authenticate/verify | Verify(body) |
| GET /api/passkeys | List |
| PATCH /api/passkeys/:id | Rename(id, label) |
| DELETE /api/passkeys/:id | Revoke(id) |
| POST /api/auth/reset | Clear |

Use `status_readonly` directly without a preflight read. Pass the normalized
UI password or the empty string for disabled authentication. Provide
`std.os.Libc`, `ocpasskey.Native` and `ocuisecret.Native`. The function calls
`ocuisecret.readBindingLocked` before reading the store on the same directory
descriptor, under one lock. A missing store counts as zero when the secret is
valid or both files are absent before first login. Other secret failures
return 503 without opening the store.
An unsafe or malformed store returns 503 without writing. Keys of another binding count as zero.
At startup call `ocpasskey.recover(profile, password)` with the same services
as `status_readonly`. False means unavailable. Disabled authentication skips
the profile. Status, list, authentication options and anonymous assertion
verification refuse pending recovery without modifying the journal.
Authorized management writes run `recoverLocked` first.

Web running under umask 0002 can create mode 0664. Readers reject group-writable
stores. Only during an explicit offline import from a trusted profile, call
`ocpasskey.migrate_permissions(profile, password)` with the same services as
`status_readonly`. It requires an owner-only 0700 directory, a single-link
regular file owned by the process user and a validated store with matching
binding. It changes exactly 0664 to 0600 via the open descriptor. False means
the import must stop. Never run this during an HTTP request.

`Reply` is final JSON for action `Reply`. Admit login attempts before `Verify`.
Record a failed attempt on `Failed`. Clear the rate limit on `AccountDenied`
or `Login`. Only `Login` authorizes the host to issue a session and optional
client token as in `ui-auth.ts`. For checked `Clear`, `ocuisecret.rotateLocked`
owns the journal and both writes. The callback only serializes the empty store.
Always check `reply.invalidate_sessions` before returning an HTTP response,
including 503. If true, revoke sessions, close their streams and clear the
cookie before releasing the host authorization barrier. Retire the generation
permanently, including active requests, tickets, pipes, SSE, WS and PTY.
`reply.rotation_error` carries `ocuisecret.RotationError` on reset failures.
`Refused` and `Restored` keep existing sessions. `Committed` and `Uncertain`
invalidate them. For `Uncertain` keep access closed until recovery succeeds.
Recovery never reauthorizes a retired generation.
Rotation can fail after the signing-key rename. `ocuisecret` reports
the outcome while still locked. A changed or unreadable generation
requires invalidation even though reset cannot report success. `Cleared(n)`
means rotation succeeded. These two success actions have empty bodies:
the host must complete the operation before returning the web response.

## Supported credentials

OpenSSL 3 supplies randomness, SHA-256, public key validation and signature
verification. Blood requests discoverable credentials. It accepts canonical
CTAP2 COSE keys for Ed25519, ES256 and RS256 with a 2048-bit modulus and
exponent 65537, `none` attestation and no authenticator data extensions.
Registration requires a local session. Both ceremonies require user presence,
user verification, the serialized WebAuthn client data prefix with
`crossOrigin:false`, the exact challenge and the RP hash. Requests expire
after five minutes and verification consumes them even on rejection. Keep at
most 1024 pending requests per runtime. Status and management count all keys
for the RP, including older algorithms. Authentication only offers supported
keys. Unsupported keys alone return 422. Other differences from the web
controller include stricter origin and user handle checks, rejection of
duplicate registration IDs and a 4 MiB store limit.
