# Account on the phone

## Ownership

What the phone does with its own OpenChamber account without a server: keys (`phoneKeys.ts`, the `AccountKey` plugin), sign-in (`phoneAccount.ts`), the storage backend the Account page talks to (`phoneStorage.ts`), and pages people send to the account (`phonePages.ts`, wired to the device in `phonePagesNative.ts`). The crypto and the relay and directory wire shapes are `@openchamber/account-core`; the server's own copy of the receiving logic is `packages/web/server/lib/share-pages/account-inbox.ts`.

## Invariants

- Pages to the account are fetched for each signed-in phone account whose keys are ready, at start, on foreground, on a `page` push and when Pages opens. Every fetch is gated like the phone keys: allowed with no server runtime, or when the connected server says enterprise mode is off; and each request checks the enterprise flag again before it leaves (`beforeRequest`), so in enterprise mode nothing reaches the relay or the directory.
- A share is fetched once: an opened, refused or gone share is recorded by its id until a week after its deadline. Each import is committed on its own. A definitive failure for one page (the sender's storage is gone, the page is refused) records it as refused and the round goes on; a transient one (429, 5xx, network) ends the round, keeps what was imported and retries on the next round.
- Approval is bound to the runtime it was read for: a connected server must answer its policy route with a parsed policy saying `enterpriseMode: false` (`readConfirmedEnterpriseMode`; a 404 or a failure is not a yes), for that runtime generation. A runtime switch or an enterprise flag stops every later request and write of that round.
- Sign-out marks the account as leaving synchronously before anything else (`phonePageGenerations.ts`) and clears the mark only after the credential is removed and the cleanup finished: while it is set no round or answer starts for it, requests of a round that started earlier stop, and no write for that account and device lands after its cleanup.
- An import is recorded only after its document's IndexedDB transaction completed.
- The archive timestamp lives in the same protected account and device index as the page. Local archive and restore use the same write queue and generation checks as sync. An unreadable index blocks writes until it can be read.
- The phone reads `pageDelivery` from the account service before it opens the account inbox. The first verified sender pin is kept silently; later pages from changed keys show a warning.
- Page keys, the context and manifest, the sender candidate, sender pins and the answer live in the `AccountKey` plugin's protected state, one entry per own account and device, like the keys' own state. The document stays as the relay sent it, sealed with the page key, in IndexedDB, and is opened in memory when shown.
- Sender trust matches the server: nothing is pinned on receipt. A sender with no pin is unconfirmed. "Codes match" (button or scan) re-reads the directory's chain and, inside the serialized update, pins only the root that is both the page's and the directory's current one, and only when the pin is still the one read before the directory fetch (else `safety_code_changed`); a same-root pin only moves forward. Comparing a page from before a key change is refused as "Their keys changed since this page". Later pages verify against the pin and advance it; a different root shows as changed keys with the old code.
- An answer goes out exactly as reviewed: no trimming or truncation on the phone; a summary or data past the limits is refused.
- Sign-out (`forgetPhoneAccount`) deletes that account's pages, documents, pins and seen record.

## Decisions

### Why the phone receives its own pages and not through the connected server

The push reaches the phone's account, while the server it is connected to may be signed in to another account or to none, so a page read only through the server would often never show. The server keeps receiving for its own account; the Pages list shows both, the phone's copy first.

### Why the document is kept sealed and not as plain HTML in the keychain

Shared documents run to megabytes, which the keychain is not built for. Keeping the relay's ciphertext in app storage and only its 32-byte key in protected state gives the document the same protection as the key without filling the keychain.

Phone pages read the signed-in accounts from the keys event itself. Calling
the keys runtime's `status()` from that listener announces again and recursed
until the stack overflowed.

### Why the phone asks for notifications at sign-in, once

Requests to add a device and pages from people reach a phone only as notifications, and a phone starts with them off. So the moment a phone signs in to its first account (the account list goes from none to one or more while the app is open), `MobileNotificationsAsk` asks once, with the reason, and its Turn on runs the system permission prompt (`phoneNotifications.ts`). Not now, or a permission the system refused, is remembered on the device (`openchamber.phoneNotificationsAsk.declined` in local storage) and the question is not asked again; the account section of Account then shows a quiet line with Turn on while notifications stay off, or where to allow them when the system blocks them. With an account signed in, the phone registers for notifications even with no server connected (`useNativePushRegistration`), so the account's pushes do not wait for a connection.

### Why the welcome screen shows a signed-in account with no machines

A phone signed in to an account that has no machine to connect to still shows the account under "From your account", with "No machines yet", and the row opens Account in a full-screen surface. Hiding the section left the person no sign that they were signed in and no way to Account without a server.

### Why the phone's account API comes from a link and not only from the build

A phone takes the account API and its pages relay from local storage first and from the build (`OPENCHAMBER_ACCOUNT_API_URL` and `OPENCHAMBER_ACCOUNT_RELAY_URL`) second. The link `openchamber://account-api?url=<https URL>&relay=<https URL>` stores the API and optional relay together. Both origins must be on `openchamber.dev` or one of its subdomains, and a link cannot redirect the production API's relay to another origin. An API-only link, including a value stored by an older build, uses the default production relay for the production API. Other APIs need the `relay` parameter for account pages; they keep working for sign-in without it. The phone only uses the relay for credentials from the selected API. A link that repeats the stored settings does not reload the app.

`openchamber://account-api?off` stores `off`, which wins over the build. Turning off first removes the account's push registration for the address in use (`removeAccountPushFor`, at most five seconds) and clears the native seal ids; when the removal does not get through, the address is kept in `openchamber.accountPushRemoval` and the removal is tried again at every start and when the phone comes online (`settlePendingAccountPushRemoval`), without turning accounts back on. Enterprise policy still turns accounts off whatever the switch says.

With no address (`phoneAccountsOn()` false), nothing account-related runs on the phone:

- The phone backend answers `not_launched` before it reads the keychain, runs no first-install cleanup or revocation queue, and its `subscribe` installs no foreground listener and no revalidation timer.
- The native account inbox (`phonePagesNative.ts`) and the keys runtime are not created: the received-pages feed, the page list and `syncPhonePages` skip the phone side, so only the connected server's link pages show; a disconnected phone does not open the account-only Pages surface for `openchamber://pages`.
- `useNativePushRegistration` skips the account push branch and keeps paired-server push.
- Account links (`settings/account`, enrolment links) open nothing; on web and desktop the same links open only when the account status says accounts are available (or enterprise mode, which shows its notice).

On web and desktop, once a runtime answered `not_launched`, event-stream reconnects do not ask its account status again; selecting another runtime does. Scheduled tasks read the account's devices and show another runner or Run here only while accounts are available.

`openchamber://account-api?off` removes the account push registration (waited for at most 5 s) and clears the native seal device ids before it stores `off` and reloads, so the native notification handlers have nothing left to open an account push with.

