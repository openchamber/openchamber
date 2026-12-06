# Account settings

## Ownership

The Account page and its dialogs: the signed-in account and the sync section (`storage/`) with its invitations and approvals. Machine membership and key access are shown with the computers in Settings → Machines. The keys and their states come from the server (`packages/web/server/lib/account-keys`) or the phone (`lib/account/`); sync status comes from the sync engine (`packages/web/server/lib/account-sync`). This module only shows them and sends the person's choices.

## Invariants

- What the page says about sync comes from the keys and sync state of the device showing it, never from an action taken on another device. A device that approves another says what is left to do there, not that the other device syncs now.
- Adding a device by comparing codes takes a choice on both devices. The approver picks the code the new device shows, then a toast that stays until dismissed says to finish on the new device with "I picked this code there". The new device asks to choose its code on the other device and confirm here, with that confirmation as its primary button, and its waiting line says whose step is next: its own confirmation, then the other device's choice. It turns to the sync view only when its own keys are ready.
- While a first sync waits for the choice between the account's data and this machine's (`needs-choice` on any kind), the status line says so in the waiting tone above the choice, instead of a sync time (`storage/storageStatusText.ts`).

## Decisions

### Why the approver's message is a lasting toast and not a line in the request

Once the approver picks the code, the request leaves its list, so there is no row left to hold a message. A toast that stays until dismissed keeps the next step in sight while the person goes to the other device, which a toast that fades after a few seconds would not.
