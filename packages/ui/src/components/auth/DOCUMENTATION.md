# Session authentication

## Ownership

This module owns the session gate, password and passkey login orchestration, and the mid-session expiry banner. Runtime auth helpers own requests and the shared expiry state; directory and persistence modules own home resolution and stored workspace preferences.

## Invariants

- Retry bookkeeping survives re-renders. Pending retry timers clear on unmount, endpoint switches, and definitive session answers. Network failures do not establish a password requirement; a 401 does.
- A successful session check marks the shared auth store authenticated even when the gate already has that state. Login in another tab can leave the gate state unchanged, so a state-change effect alone cannot clear expiry.
- A desktop window adopts a client token that another window of the same app renewed for its server (`openchamber:client-token-renewed` from main, `packages/electron/DOCUMENTATION.md`) the same way the unlocking window applies its own, so the gate checks the session again and one unlock opens every window. A token for another server or for another machine saved at the same address, or the one the window already holds, changes nothing. A window on the private relay adopts none: a renewal names its server by address, and a relay window's address is the page's own origin, which in a build that loads the UI from the local server is also the local server's, so the match would hand one machine's token to another and close the tunnel. `desktopClientToken.ts` owns both sides: storing the token an unlock issued, marked with `renewedClientTokenServer` so main shares it, and adopting one another window stored.
- A client token issued by an unlock replaces the window's credential and nothing else: the window stays on the same endpoint and, over the private relay, on the same tunnel (`keepRelay`, `../../lib/DOCUMENTATION.md`). The token is saved to the host the window is on, found by its runtime key, because over the relay the runtime's address is the page's own origin and matches no saved host; for the same reason a relay window's token is never stored as the local server's. The server id in the sign-in answer decides first, or the one in `/health` when the answer has none. When another saved machine answered at the window's address, the token is saved for that machine, the window stays signed out and says who answered: its own machine would get the token once it is back. A window without a saved machine saves the token to the machine with that id. Machines without an id are matched by address: the only one there, or the ones there that hold the token the window was using.
- Mid-session expiry leaves work visible and interactive. The banner's explicit login action requests a session check through `reauthenticating`; a genuine 401 enters the full locked flow, and successful authentication restores `ok`.

## Decisions

### Why bounded retries and not a single session check

The first relay request can race the tunnel's initial WebSocket attempt, which rejects queued requests before reconnecting; lossy links and backend startup can also recover without user action. Transient failures receive a bounded retry budget before the error screen appears, while successful responses, 401, and 429 end retries.

### Why the desktop window on its own server opens without waiting for the check

Main issues that window's client token itself and the server always accepts it (`packages/electron/DOCUMENTATION.md`), so the session check can only confirm what is already known. The gate starts that window authenticated, which lets its cached state paint before the server answers, and keeps it authenticated when the check fails: a dead server is the server-unavailable screen's to report (`../connection/DOCUMENTATION.md`). Settings and workspace pointers still sync when the gate authenticates; their requests wait in main until the server is up. A 401 still locks the window. Remote hosts, the web and mobile wait for the check, so nothing cached shows before a password is verified.

### Why local-runtime detection includes same-origin defaults and loopback aliases

An empty API base targets the desktop page's embedded server, and loopback aliases address that same machine. These targets need `desktop-local` client metadata because the server's client-create gate rejects untagged local tokens.

### Why home resolution gates mounting for a bounded wait

The unauthenticated page-load home lookup can fall back to `/`, so the app waits for an authenticated lookup to avoid starting work in the wrong directory. The lookup has no timeout of its own, so the gate releases the app after 10 seconds if it stalls.

### Why workspace pointers load only during bootstrap

The first authentication on a page load adopts persisted workspace pointers. Reauthentication preserves the window's current workspace because shared settings can contain another window's pointers.

### Why the expiry banner sits below the header

The desktop header can be a window-drag region that prevents clicks. Placing the banner below it keeps the login action clickable.
