# account-core

## Ownership

`@openchamber/account-core` owns the byte formats of account storage and the crypto around them: the data envelope (E1), wraps (W1), heads and their chain rules, the keyring, enrolment codes and tags, the recovery kit and box, object ids and logical keys, cutover manifests, the org admin sealed record, the three-way merges, and the zod contracts of `/v1/keys` and `/v1/sync`. It uses WebCrypto only, so the same code runs in the OpenChamber server, in Bun, in browsers and in the iOS and Android WebViews.

It does not own where keys live, how ceremonies are sequenced, or what syncs. Device key storage and ceremonies belong to `packages/web/server/lib/account-keys` and the mobile key runtime; the sync engine is `packages/web/server/lib/account-sync`. Compression is injected (`Compression`): Node `zlib` on the server, `fflate` in the app.

## Invariants

- A reader fails closed. An unknown format byte, an unknown flag bit, a bad length, trailing bytes, a document with an unknown or missing field, or a document not in canonical form rejects with an `AccountCoreError` carrying a stable `code`. Callers branch on `code`, never on the message.
- Every JSON document inside a format (object header, head, key grant, keyring, recovery box, cutover manifest, sealed record payload) is canonical: keys in the order of its zod schema, no whitespace, numbers as `JSON.stringify` writes them. The writer serializes through the schema; the reader parses, validates, re-serializes and compares with the bytes it got. This also rejects duplicate keys, which `JSON.parse` would silently collapse.
- Wherever the keyspace id or the incarnation is part of a KDF salt or an AAD, its UTF-8 text is used (the incarnation is its 22-character base64url text, not the 16 raw bytes).
- A head transition is valid only under the rules in `head.ts`: devices are appended or revoked and never change; a revocation or a new recovery bumps the generation; the key commitment and the keyring digest change exactly with the generation; every public key a head adds must import as a P-256 point; an org admin head carries `orgEncPub` and changes it exactly with the generation. `encodeHead` refuses a head that breaks the single-head rules, so the vector generator writes invalid heads through `headSchema` directly.
- A key from a grant is trusted only after `assertKeyCommit` against a verified head. `openKeyGrant` checks the payload fields; it does not make the key trustworthy by itself.
- `vectors/*.json` are generated once by `bun test/generate-vectors.ts` and committed. Regenerating replaces every random input; the website copies these files and asserts the same bytes, so regenerate only when a format changes on purpose and copy the result there.

## Running the vectors

- Bun: `bun test test/` in this package.
- A browser page: `bun build test/vector-page.ts --target=browser --format=iife --outdir <dir>`, add an `index.html` with `<script src="vector-page.js"></script>`, serve it over `http://localhost` (WebCrypto needs a secure context), and read `window.vectorResults` or the page title (`PASS <n>`). Add `?report=<url>` to have the page POST its results. It uses `fflate`, the app's decompressor.

## Decisions

### Why canonical JSON is checked by re-serializing, not by a custom parser

A hand-written strict parser is more code to keep identical across runtimes. Parsing with `JSON.parse`, validating with the schema and comparing `JSON.stringify` of the result with the input gives the same guarantee (one byte form per document, no duplicate keys) with the engine's own JSON implementation, which behaves the same in V8 and JavaScriptCore.

### Why the object header rejects unknown fields

A newer writer that adds a header field without a new format byte would otherwise be read by an older build that ignores the field and may overwrite the object. Rejecting the field makes the older build report the object and keep away from it, which is what the plan asks for ("update OpenChamber on this device").

### Why the gzip limit is enforced while inflating

The trailer's declared size is attacker-controlled. Node's `gunzip` takes `maxOutputLength`; the `fflate` wrapper used by the app streams and stops at the limit. Both reject a 9 MiB zero bomb in the vectors.

### Why diff3 gives up on very different texts

The Myers diff keeps one row per edit step. Past 2,000 edit steps the side counts as one changed region, so the merge reports a whole-body conflict. A conflict is the safe answer for texts that different, and it keeps memory bounded on large plans.
