# account-keys

## Ownership

This module holds this server's keys for account storage and runs the key ceremonies of the storage plan: setup with the recovery kit, enrolling this device with a typed code, approving another device, restoring from the kit, rotation after a revocation, a new kit, and leaving a storage that was reset on the site. It owns `<data>/account-keys.json`, the key status shown on the Account page, the routes under `/api/openchamber-account/keys` and `/api/openchamber-account/accounts/:id/keys/*`, the `openchamber:account-keys.changed` UI event, and its subscription to the account service's change channel for every signed-in account. The socket itself belongs to the shared hub in `../openchamber-account/channel.ts`, created here in `startServerAccounts`: the API keeps one channel socket per device, so storage and the relay wake share the owner device's socket instead of each opening one. `accountKeysChannel` parses each message with `channelMessageSchema`, ignores types it does not know (`connect` is the relay wake's), and reports each (re)open as `{ t: 'open' }`.

It does not own the byte formats and crypto (`@openchamber/account-core`), the sign-in and the token (`openchamber-account`, which hands over `credentials()` and calls back on sign-out), or what syncs (`account-sync`, which gets a `KeyAccess` from here through `onKeys`). The cutover manifests of a rotation are built by `account-sync/rotation.ts` and passed in as a `CutoverBuilder`, because they need the sync transport and the envelope reader.

The ceremonies, the `/v1/keys` client and the runtime state machine live in `@openchamber/account-core` (`src/keys/`), because the phone runs them too, over its own `AccountKeyStore` (the native `AccountKey` plugin for the key pairs and the state). This module keeps the key file (`key-file.ts`), the routes and the server composition (`server.ts`: unref'd timers, the outbound proxy, the cutover builder).

## Invariants

- A key file that exists but cannot be read is `keys-unreadable`, never a reason to make new keys: `deviceKeys(true)` and `read()` throw `KeysUnreadableError` and leave the file as it is. A device listed in the storage's head that has no key here is `keys-unreadable` too. The way back is signing out and in again, which gives the machine a new device id.
- The account data key is never written in clear. The file keeps it sealed to this device's own encryption key (`selfWrap`, W1 mode 1); a ceremony in flight keeps its candidate key the same way in `pending`.
- Every ceremony that publishes (setup, restore, rotation, a new kit) writes `pending` before the call and saves the result after it. A lost answer leaves `pending`; the next status read adopts it when the server's chain holds the head it was about to publish, and drops it otherwise. An enrolment keeps its code key in `pending` until the grant is opened and sealed to this device, so a restart between approval and saving still finishes.
- A grant's key is trusted only after `assertKeyCommit` against a head this device verified. A new device trusts the head named in the code-bound grant and checks the whole chain from the first head; every later head is reached from the pin.
- Setup and a new kit publish nothing until the person types the kit's last four characters. The kit lives in server memory for 30 minutes and is sent only in the answer that shows it and in `GET .../keys/draft`.
- Revocations waiting in the keyspace are rotated by the first enrolled device that sees them, after any status read (start, a channel message, the Account page, a commit refused with 423). The rotation marks exactly the waiting devices, wraps the new key to every remaining device and to the recovery key, and lists every namespace with objects in a cutover manifest.
- Sign-out (here or on the site) removes the account's keys and its sync state from this machine; synced files stay. A token the service answers 401 asks the account runtime to check and sign out.
- Only the first signed-in account syncs on a machine (`syncs: true`); keys are kept for every signed-in account.
- A new device's request shows a six-digit check code (`enrolment.check`), and an approving device that opens an `add-device` link (a phone's camera, a link from anywhere) shows the same check before approving (`POST .../keys/enrolments/:id/check`, `{ check: null }` when the code does not open the request's tag). It is derived from the PBKDF2 code key and the whole request (keyspace, enrolment id, device id, both keys), so it is a check that the request is the one on the person's own screen and gives nothing toward the code. The binding stays the code-bound grant.
- Starting an enrolment withdraws the device's earlier request that still waits, so nobody approves a request the device no longer follows.
- An invitation (`POST .../keys/invitation`) lives in memory for 10 minutes. Requests are checked against its code locally, without reporting a mismatch to the service, so unrelated requests keep their attempts; the matching one is approved without a click, because only a device that scanned the QR can know the code.

## Decisions

### Why adding a machine is approved with its code and not by comparing codes on the other device alone

A new machine pins whatever key chain it first verifies, and only devices of that chain can connect to it later. In a fresh machine everything arrives through the account service, so if the person's only action were picking a code on another device, the service could run the whole exchange with a device and a chain of its own and the machine would pin it. So one action must carry something from one screen to the other that the service never sees: the 12-character code, scanned from the QR with a phone or pasted into the request on a computer. Then a person needs two steps in all, signing in and approving. Comparing codes stays available and still asks for a confirmation on the new device as well, because the comparison binds only the device it is confirmed on. A password-authenticated key exchange over a short code was the other way to get one step; WebCrypto has none, and writing one ourselves was rejected.

### Why the ceremonies take a store interface instead of the file

The phone keeps its key pairs in the Secure Enclave or Android Keystore, where the private key cannot be exported, and its state in secure storage. `AccountKeyStore` hands out `DeviceKeys` (ECDH and sign as functions) and plain state, which both fit, so the ceremonies are written once.

### Why the kit is confirmed by its last four characters before anything is published

Publishing first and asking after would leave a storage whose only way back was never written down, as soon as the window closes. Holding the setup in memory until the four characters are typed costs a redo after a restart, which is cheap.

### Why the cutover manifest is built from server snapshots and not from local sync state

The server refuses a rotation that leaves out a namespace with objects. A device that has no adapter for a kind (an older build, a kind turned off here) still has to list that kind's objects, or the other devices lose them at the cutover. Opening every object of a snapshot with the old keys covers every namespace, and an object that does not open under the account's keys is left out on purpose.

### Why the engine runs for one account per machine

Two signed-in accounts syncing the same local stores would copy one account's settings and library into the other. The first account in sign-in order syncs, and the others show which account does.

### Why there are development hooks in the server

`OPENCHAMBER_ACCOUNT_KEYS_CRASH_AFTER=<ceremony>` stops the process right after the server accepted a ceremony, and `OPENCHAMBER_ACCOUNT_SYNC_TEST_DIR` syncs a plain folder as the `sync-test` namespace. The live run in `test-support/live-staging.ts` uses both to prove crash recovery and decryption across devices against the real service; neither is set in a normal start.

## Running it against staging

`test-support/live-staging.ts` provisions a throwaway account in staging D1 (through `wrangler` in the website's `apps/api`), runs real servers as devices and deletes the account at the end. `test-support/provision-staging.ts` makes such an account for a check by hand: it writes each device's credential into a data dir, and revokes, resets or deletes on the site's behalf.

Set `OPENCHAMBER_ACCOUNT_API_URL` and `OPENCHAMBER_ACCOUNT_SITE_URL` before running either script with `--backend <openchamber-website>/apps/api`. The live script also accepts `--api` for the staging API.
