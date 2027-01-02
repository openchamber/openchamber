# account-core

## Ownership

`@openchamber/account-core` owns the byte formats of account storage and the crypto around them: the data envelope (E1), wraps (W1), heads and their chain rules, the keyring, enrolment codes and tags, the recovery kit and box, object ids and logical keys, cutover manifests, the three-way merges, and the zod contracts of `/v1/keys` and `/v1/sync`. It uses WebCrypto only, so the same code runs in the OpenChamber server, in Bun, in browsers and in the iOS and Android WebViews.

It also owns the key ceremonies and the key runtime both the server and the phone run (`src/keys/`: `ceremonies.ts`, the `/v1/keys` client `keys-api.ts`, the `AccountKeyStore` contract, the runtime state machine in `runtime.ts`, and the QR links in `links.ts`). It does not own where keys live or what syncs: the server keeps its keys in `packages/web/server/lib/account-keys`, the phone in the native `AccountKey` plugin (`packages/ui/src/lib/account/phoneKeys.ts`), a browser that signs in to its own server in IndexedDB as non-extractable WebCrypto keys (`packages/ui/src/lib/account/browserKeys.ts`), and the sync engine is `packages/web/server/lib/account-sync`. The runtime gets its timers, fetch and channel from the host, so a server can keep them from holding the process open and a phone can use its native HTTP. Compression is injected (`Compression`): Node `zlib` on the server, `fflate` in the app.

## Invariants

- Account pages have one built-in API and relay pair, for production. For other APIs the caller supplies an HTTPS relay origin.
- A reader fails closed. An unknown format byte, an unknown flag bit, a bad length, trailing bytes, a document with an unknown or missing field, or a document not in canonical form rejects with an `AccountCoreError` carrying a stable `code`. Callers branch on `code`, never on the message.
- Every JSON document inside a format (object header, head, key grant, keyring, recovery box, cutover manifest) is canonical: keys in the order of its zod schema, no whitespace, numbers as `JSON.stringify` writes them. The writer serializes through the schema; the reader parses, validates, re-serializes and compares with the bytes it got. This also rejects duplicate keys, which `JSON.parse` would silently collapse.
- Wherever the keyspace id or the incarnation is part of a KDF salt or an AAD, its UTF-8 text is used (the incarnation is its 22-character base64url text, not the 16 raw bytes).
- A head transition is valid only under the rules in `head.ts`: devices are appended or revoked and never change; a revocation or a new recovery bumps the generation; the key commitment and the keyring digest change exactly with the generation; every public key a head adds must import as a P-256 point; an org admin head carries `orgEncPub` and changes it exactly with the generation. `encodeHead` refuses a head that breaks the single-head rules, so the vector generator writes invalid heads through `headSchema` directly.
- A key from a grant is trusted only after `assertKeyCommit` against a verified head. `openKeyGrant` checks the payload fields; it does not make the key trustworthy by itself.
- `vectors/*.json` are generated once by `bun test/generate-vectors.ts` and committed. Regenerating replaces every random input; the website copies these files and asserts the same bytes, so regenerate only when a format changes on purpose and copy the result there.

- A device is added through the 12-character code, a QR link that carries the same code, an invitation code the enrolled device made, or the match code. The match code is derived from the revealed secret, the challenge nonce, the enrolment id, both public keys of the new device and the signing key of the approving device, and each side computes it from what it holds; a server could swap keys otherwise. The approver pins the request's keys and commitment before it sends its challenge and checks the revealed secret against that commitment; the new device pins the challenge before it reveals. A new device accepts a sealed grant only after the person confirmed the code on it too, and only when the head that added it is signed by the approver whose key went into the code; every other path stays code-bound.
- Machine access is proven with device keys (`connect.ts`). A requester signs `connectProofMessage` = SHA-256 of `aad("openchamber-account-v1 connect", keyspace, incarnation, grant, instanceId, machineDeviceId, requesterDeviceId, nonce, at)` (`at` as decimal text, `nonce` 16 random bytes in base64url) and sends `{ deviceId, nonce, at, sig }`; the machine checks it against its own members: a live member, `|now - at|` within five minutes, a nonce not seen before. A machine signs its relay route with `relayRouteMessage` = SHA-256 of `aad("openchamber-account-v1 relay route", keyspace, incarnation, instanceId, machineDeviceId, serverId, relayUrl, JSON of {kty, crv, x, y} in that order)`; a requester keeps the route only when that machine device is a live member of its own members (`keepSignedRelayRoutes`). Signatures are P-256 ECDSA over the digest, 64 bytes P1363, base64url.
- A browser signs in to its own server with its device key (`connect.ts`): `browserLoginMessage` = SHA-256 of `aad("openchamber-account-v1 browser login", keyspace, incarnation, instanceId, browserDeviceId, challenge, at)` (`at` as decimal text, `challenge` 32 random bytes in base64url chosen by the server); `verifyBrowserLogin` accepts it only for a live member whose `signPub` is the key the browser presented, with `|now - at|` within five minutes. The server spends the challenge itself.
- A phone never rotates (`buildCutovers` is absent there); the first computer that syncs does it.

## Running the vectors

- Bun: `bun test test/` in this package.
- A browser page: `bun build test/vector-page.ts --target=browser --format=iife --outdir <dir>`, add an `index.html` with `<script src="vector-page.js"></script>`, serve it over `http://localhost` (WebCrypto needs a secure context), and read `window.vectorResults` or the page title (`PASS <n>`). Add `?report=<url>` to have the page POST its results. It uses `fflate`, the app's decompressor.

## Decisions

### Why the workspace install builds account-core

The UI and server import the package's compiled entry point. The root
`postinstall` builds it so tests and dev servers can run from a fresh checkout.
The production server build also compiles it before vendoring the output,
which lets Docker install dependencies with `--ignore-scripts`.

### Why the package entry lists its exports

`src/index.ts` lists the symbols consumers import and the types their generated
declarations reference. Helpers shared only between modules in this package
use relative imports, so adding an export to one module does not add it to the
package contract.

### Why canonical JSON is checked by re-serializing, not by a custom parser

A hand-written strict parser is more code to keep identical across runtimes. Parsing with `JSON.parse`, validating with the schema and comparing `JSON.stringify` of the result with the input gives the same guarantee (one byte form per document, no duplicate keys) with the engine's own JSON implementation, which behaves the same in V8 and JavaScriptCore.

### Why the object header rejects unknown fields

A newer writer that adds a header field without a new format byte would otherwise be read by an older build that ignores the field and may overwrite the object. Rejecting the field makes the older build report the object and keep away from it, which is what the plan asks for ("update OpenChamber on this device").

### Why the gzip limit is enforced while inflating

The trailer's declared size is attacker-controlled. Node's `gunzip` takes `maxOutputLength`; the `fflate` wrapper used by the app streams and stops at the limit. Both reject a 9 MiB zero bomb in the vectors.

### Why diff3 gives up on very different texts

The Myers diff keeps one row per edit step. Past 2,000 edit steps the side counts as one changed region, so the merge reports a whole-body conflict. A conflict is the safe answer for texts that different, and it keeps memory bounded on large plans.

### Validation and transport notes

A typed code is held as its canonical letters and may still have a wrong length or letter until validation rejects it. A connection lost inside a good answer is a network failure, not an unreadable answer.
