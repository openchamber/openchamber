# Machine work

## Ownership

Work this computer does on another of the person's machines, and what a machine answers when a hub sends it work.

Hub side, under `/api/openchamber/nodes/:id/…` and built by `createMachineWork` (`server.ts`):

- Provisioning a machine with the account (`provision.ts`, `provision-jobs.ts`): device-code sign-in, key enrolment, the first sync with the account's copy, and the list of logins that cannot be copied. `provisionWithAccount` takes a `call` that reaches the server being provisioned: a hub passes a machine, the `openchamber host` CLI (`packages/web/bin/lib/commands-host.ts`) passes its local server.
- Sending a project (`send-project.ts`): a checkout the machine already has or a fresh clone made there, plus the gitignored files the person picks.
- Moving a session (`move-session.ts`, `moved-sessions.ts`): its checkout first, then its history, then the pointer left behind here.

Machine side, under `/api/openchamber/node/…` (`intake.ts`): register a project the hub cloned, take carried files, and prepare the checkout a moved session continues in. These routes sit behind the server's normal authentication; a hub calls them with its token for this machine.

Machine side, the consent to account setup (`account-consent.ts`): the guard in front of `/api/openchamber-account/*` for hub clients, the hub's request under `/api/openchamber/node/account-consent/request`, and the person's list and answer under `/api/openchamber/node/account-consent`. The window shows the request in `AccountConsentPrompt` (`packages/ui/src/components/sections/machines/`), reloaded on `openchamber:account-consent.changed`.

`node-call.ts` is one JSON request to a machine through the hub's route and token for it. The registry, routes, tokens and transport belong to `../nodes/`; `extension.ts` plugs it into the hub through `createMachinesRuntime`'s `extend` hook: the hub hands over its route and token access (`MachinesHubAccess`), and this module brings the account keys and session access from `runtime.ts`, so nothing account-related enters `../nodes/` and the hub ships without accounts.

## Invariants

- No server identity is copied. Provisioning signs the machine in and enrols its own keys; nothing of this computer's identity, relay keys or tokens goes to the machine.
- Files travel only over a route that keeps them private: SSH (including a desktop SSH forward) and the relay always, a direct route only over https or to a loopback address (`routeCarriesSecrets`). The hub refuses to send files otherwise, and refuses a Move whose checkout has new (untracked) files with `insecure_route` before anything is pushed or sent; the Move plan names those files by path and says whether the route keeps them private, so the dialog shows the refusal before the person presses Move. The patch of tracked files and the transcript travel like every other request to the machine.
- Only files git ignores and does not track travel, checked on both sides: the hub reads them again from disk and refuses a path that left the checkout or is not ignored; the machine refuses a path that is tracked, not ignored, a symbolic link, inside `.git`, or outside the project. Each file is at most 1 MB and all of them together at most 8 MB, on both sides.
- A moved session gets a new id there (`newSessionId`, OpenCode's shape with a descending time part, so it sorts as the newest). The hub's own session id wins in the merged session list, so reusing the id would hide the moved copy behind the original.
- The original session stays here as a read-only pointer. Its metadata carries `openchamber.movedTo` for the window, which replaces its composer with the pointer and a button to open the copy and keeps it out of In work; the same write closes its work (`openchamber.work` to `done`) when it was open, since the work continues in the copy, and `<dataDir>/machine-work/moved-sessions.json` is what the server enforces: prompts, commands, shell runs, skills and queued messages for it are refused with `session_moved` before the dispatcher sees the request, and with `session_moving` while a move of it runs; one move of a session runs at a time. Writes of the file are serialized. Work already queued in the message queue or a goal continuation calls OpenCode directly and is not stopped by this guard; a move starts only while the session is idle. The file is read once at start and kept in memory, so the refusal costs no request.
- The session's paths are rewritten from this computer's checkout and project to the machine's, in any string value and in `file://` sources. Text inside a message is never searched. A file attachment from outside the checkout keeps its bytes inline and loses its path.
- A machine clones with its own git identity profile, chosen as the UI chooses one: an account profile for that host first, then the machine's default profile, then the machine's system git.
- The clone URL leaves without any user name or password it carried; the machine uses its own credentials.
- A failed `git diff` or file listing stops the move before anything is pushed or sent; a large change is never dropped silently.
- Before the carried changes land on the machine, the checkout must be clean, no carried new file may exist there, and the patch must pass `git apply --check`; each write resolves its folder and refuses one that leads out of the project through a link, and a new file is created exclusively. A move that fails after that leaves the checkout changed; the next attempt then stops on `checkout_dirty` with the folder named.
- A sync kind that is turned off, blocked by policy, retired by the account or newer than this build does not keep provisioning waiting.
- When enrolment shows a match code instead of being approved by the invitation, the hub job waits until the person confirms in the window that they picked the code on the other device (`POST .../account/match-seen`).
- An existing checkout on the machine is moved forward only when it is clean and the move is a fast-forward. A checkout with changes of its own, or a branch whose history went elsewhere, is left as it is and the move fails with that reason.
- A hub client reaches this machine's `/api/openchamber-account/*` only when the way it was let in shows consent here (its client record's `authMethod`: `pairing`, which SSH enrolment uses too, `password`, `passkey`, `desktop`, `account-grant`), or a person on this machine answered Allow to its request. Anything else, `open` (created with no UI password) and a record with no method alike, gets 403 `consent_required`, checked on the lowercased path before any account route. A hub client can neither list nor answer requests (403 `hub_not_allowed`). A request ends after 10 minutes unanswered, Decline ends it, and an Allow holds for that client id until this server restarts. The hub job asks first, before any sign-in step, and ends with `consent_declined`, `consent_timeout`, or `needs_update` for a machine without the route; cancelling while it waits takes the request back. `openchamber host` calls its own server with the UI password, not a hub token, so it asks nothing. With accounts off none of these routes exist (404 `not_launched`) and the guard is not installed.
- A provisioning job lives in memory while it runs and for ten minutes after. Nothing survives a restart, and every step is read again from the machine, so starting again continues where the machine is.
- Every hub route refuses while policy turns remote machines off, and answers 404 for a machine that is not registered.

## Decisions

### Why a move pointer names the session left behind

OpenCode copies metadata when it forks a session, before OpenChamber can remove the copied pointer. The UI checks `movedTo.sourceSessionId` against the session it is showing. Pointers written before that field was added still work.

### Why the hub drives provisioning through the machine's own routes and not a provisioning API of its own

The machine already has account routes for its own sign-in, enrolment and sync, used by its own Settings page. Driving those routes over the hub's connection keeps one implementation of each step, lets the same code serve the CLI on the machine itself, and leaves the machine's account state where the machine's own UI reads it.

### Why consent to account setup is given on the receiving machine and not in the hub's dialog

Setting a machine up sends the account's settings, library, API keys and sign-ins to it, and a machine with no UI password can be added by anyone who knows its address. A confirmation in the hub's own window would only ask the person who started the setup, who may not own the machine. So the machine decides from what it recorded when it let the hub in (`authMethod` on its client record, never the hub's own record of how it enrolled): a pairing link made there, its password, its own window or its account already showed that a person there let the hub in; otherwise a person there must press Allow, and the machine's server refuses the account routes to that hub until then. The rule binds hub clients only: on a machine with no UI password an anonymous request from its network still reaches every route, as it did before.

### Why the machine's keys are approved through an invitation from the hub and not a code the person types

When this computer holds the account's keys, it opens an invitation and hands its code to the machine's enrolment request, so the request is approved here without the person copying a code between screens. When this computer holds no keys for that account, the machine shows a code to approve on any device in the account, as a fresh sign-in would.

### Why the CLI's sleep keeps the process alive and the hub job's does not

`openchamber host` has nothing else keeping Node running while it waits for an approval, so its poll timer must hold the process open until the run ends. A hub job runs inside a long-lived server; its timer is unreferenced so a job waiting on a person never delays shutdown.

### Why the account's machines join the hub's registry as one more source

The account and the hub each had a list of machines. A machine of the account is now added to the hub's registry like any other (`account-machines.ts`, source `account`): the hub asks the account service for a connect grant, signs the connect proof with this computer's account key, and redeems it on the machine as a client of kind `hub` (`/api/client-auth/account-grant/redeem` with `hubServerId`), over the routes the account lists (its LAN address and its signed relay route). The registry is keyed by server id, so a machine added by hand or over SSH and also in the account stays one row. It runs every three minutes, fifteen seconds after start, and when the Machines page reads `/api/openchamber/nodes/account-machines`; a machine that failed waits ten minutes unless the person presses Connect. A machine already in the list is checked again inside the hub's one-change-at-a-time add, right before the grant is redeemed, so a hand-added or SSH machine keeps its own token when the two race. The servers of the account the hub has ever held are kept in `account-machines.json` in the data directory: one the person removed from the list stays out until they press Connect on it, instead of coming back at the next sync. An account machine whose row is refused (its client was revoked, for example after a sign-out on either side) is enrolled again once the account can grant again, keeping its row, name and settings. The sync reads the registry without probing, so a relay host that sleeps is not woken by it. Only an online server of the owner account is connected, never a phone or a browser, and only over the routes whose signature by that machine's account key holds (`checkRoutes` and `dialableRoutes` from `@openchamber/account-core`, the same check the phone runs); one with no such route is shown as having no address that passed the check instead of waiting to connect. The hub saves the account's signed relay route next to the route it enrolled over, and never asks the machine for another relay candidate the way the other ways of adding do, since that one would not be signed. Before the hub opens a new relay tunnel to such a machine it asks the account service to wake it, because an account machine keeps its relay host down while nobody uses it. Signing out leaves the rows; their tokens work again once the account is back, and machines added by hand never depend on it.

### Why a project is sent only through git, and Move only from a git checkout

A machine gets a project by cloning its remote, plus the ignored files the person ticks; nothing else is copied, so a folder that is not a git repository has no way there. Send is still offered for such a project and says so ("This project is not a git repository; a project needs a git remote to be sent to another machine", `originOf` in `send-project.ts`), next to the message for a repository with no remote, and its file list is empty. Move is not offered for a session whose folder is not a git checkout (`useIsGitRepo` false), because it would only fail in the dialog. When the machine cannot fetch the remote of its checkout during a Move, the answer names the host and says to sign in to it on that machine or add its key there (`fetch_failed`), the same advice a failed clone gives, instead of claiming the commit was not pushed.

### Why the new-session picker offers machines that do not have the project yet

The picker of a new session lists, after the machines that hold a checkout of the project, every online machine that does not, marked "not there yet". Choosing one opens Send for that machine; when it finishes, the draft's place becomes the new checkout on the machine, so the session starts there, and a failure shows Send's own texts in the dialog. An offline machine is not offered this way, and a project that itself lives on a machine offers none.

