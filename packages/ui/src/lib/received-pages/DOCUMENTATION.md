# Received page client

## Ownership

This module owns received-link parsing and the received-page API contract. The server owns keys, PIN verification, decryption and all relay calls.

## Invariants

- Only configured relay bases admit links, and the server checks them again. Every share-key fragment is removed from sent, queued and saved text even on an unaccepted host, preventing a restored draft or alternate send path from leaking a key.
- The client hands a link to the server once and thereafter addresses only its received ID. Keys and PINs do not enter persistent drafts, and enterprise mode disables every operation except capability discovery.
- Malformed list rows drop independently, failed reads throw, and unknown statuses require no action. A rejected PIN is an explicit answer with attempts remaining, distinct from transport failure; answers remain one-shot and server-sealed.
- A page sent to the account carries `via: account` and its `sender` (label, contact state, safety codes, the `accountId` and `root` they belong to); marking the sender compared names that account and root. Sources may be `message` or `plan` with steps.
- On the phone, pages sent to the phone's own signed-in account are received by the phone itself (`lib/account/phonePages.ts`), whatever server the app is connected to or none. Their ids start with `phone.`; every read, document, answer and compare for such an id goes to the phone module, everything else to the server. The list merges both: a share both hold shows once, as the phone's; a failed server read keeps the phone's pages and is reported only when there are none.
