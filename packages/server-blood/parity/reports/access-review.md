# Access review: old server at ee5b826bb2 against Blood at d265f9d27d

The question: can anybody do or read something they could not before, and has anybody lost access they had. Extra strictness counts as a defect.

Every row below marked "confirmed" was requested from both running servers on Linux with a clean environment and an invented profile. Rows about the command used the packaged `openchamber` and the old one on the same profile.

## Result

Nobody without a key gained access to a running server. One way of restarting removes the password. Six things people could do are lost or refused.

## Findings, worst first

| # | Who | Action | Old server | Blood | Conclusion |
|---|---|---|---|---|---|
| 1 | Owner | Signs in with the right password while 128 browser sessions are live | 200, no limit | 503 `Session unavailable` | Confirmed, access lost. Commands that sign in with the password use a session each. With one browser signed in, commands worked up to at least number 126, command 130 failed and the owner could not sign in. A session lives 12 hours, 7 days on a trusted device. Browsers already signed in keep working. A valid session the server has not seen since its start gets 401 too. A restart clears the count. `issue_session` in `server/login.blood`, `restore_browser` in `server/web_session.blood`. Fixed, scene `access, many sign-ins` |
| 2 | Anybody on the same computer | Opens the server after the **old** command restarted a server that the **new** command had started with a password | Old restarted by old keeps the password | The server comes back with no password, requests without a key get 200 | Confirmed, access gained. The launch record says that there is a password but no longer holds it, and the old command treats that as none. It takes an old command on a machine that already ran the new one: a rollback or a second installation. On a network address the old command refuses, but only after it has stopped the server. `web_files` in `integration/cli-native-package/registry.h` |
| 3 | Another machine of the owner | Asks for the key that protects files sent to this machine | 200 | 500 on a new profile, also after a restart, until `connect-url --relay` has run. 500 again after the machine's identity is replaced, until a restart | Fixed: scene `the key for files of a new computer`, same answers on all four pairs. Was confirmed, access lost. By reading, linking machines and moving a chat use the same key. Profiles of the old server have it. `project_held` and route 1921 in `server/project_send.blood` |
| 4 | Owner, paired device | Reads or changes environment variables of a project that is not the launch folder | 200 | 403 `Project not authorized` | Confirmed, access lost, both for projects kept from the old server and for one just added. Chats, files, Git and terminals of those projects answer as before. `environment_key` in `server/session_project.blood` Fixed on 2 January, scenes `reach-*` in `cases/knowledge.jsonl` |
| 5 | Paired device that comes through an open tunnel | Opens the event, terminal or dictation socket with a short-lived address token | 101 | 401 or 403 | Confirmed, access lost. With the key in a header the sockets open on both. Ordinary requests get 401 on both. `server/access_image.blood`, the socket branch. Fixed, scene `access, tunnel` |
| 6 | Owner who comes through an open tunnel | Uses a browser session the server has not seen outside the tunnel since its start | Devices, pairing and sockets work | 401 | Confirmed, access lost. The same session works once it was used on a direct address. Same place as 5. Fixed, scene `access, tunnel` |
| 7 | Owner, an older client | Adds a project by sending the list without the mark of the act | 200 | 403 `project_confirmation_required` | Confirmed, stricter. The interface of ee5b826bb2 knows the mark and can add projects Fixed on 2 January, scenes `reach-*` in `cases/knowledge.jsonl` |

## Small differences, confirmed

| Who | Action | Old | Blood |
|---|---|---|---|
| Device | Key sent as `bearer`, or with several spaces | accepted | 401. No client of ours found that sends it so |
| Owner | Signs in again in the same browser | the earlier cookie stays valid | the earlier cookie ends |
| Owner | Sends two cookies of the session's name, or an encoded one | the last one is read | 401 |
| Device | Address token on the port-forwarding socket without an origin | accepted | 403. The key itself works |
| Device | Asks for window visibility with an outdated cookie beside its key | 200 | 401 |
| Owner with a valid cookie and a wrong key | Reads the node's status and project list | 401 | 200. The cookie alone already allows it |
| Anybody, no password set | Asks for window visibility | 401 | 200 with `false`. Everything else is open to them by the owner's choice |
| Another machine | Names a third machine in the directory header | many addresses ignore it | 400 `no_transit` |
| Anybody | Sends the headers that mark the relay or the embedded network by hand | ignored | 403 |
| App | `GET /api/desktop/work` in a stand without the app's process | passed on to OpenCode | 403 `Desktop work unavailable` |

## What is the same

- **Roles and addresses.** About 87,000 answers over the 1161 old addresses: no key, unknown, revoked and expired keys, forged and expired cookies, a device, another machine, address tokens of each, a foreign page, a page on a neighbouring port, other host names, a tunnel, the app, with and without a password. Left are the rows above and refusals with another code.
- **Foreign page in the owner's browser.** No address opened to it that the old server kept closed.
- **Domain in front of the server.** Seven kinds of proxy headers: sign-in, sockets, devices and address tokens match.
- **End of access.** Revoked device, expired key, sign-out everywhere, a changed password after a restart, a device removed by another program: refused at once, as before. After a password change old browser sessions stay valid on both.
- **Guessing.** Wrong passwords are limited after the tenth on both.
- **Old server replaced by the new command.** Password from an argument, a variable, a file, with quotes and other letters, network address, API only, no password: the password, the address and the open sessions stay. The old record with the readable password is gone afterwards.
- **Keys of the old profile.** Devices keep working and the encryption key for phones does not change.

## Passwords and keys in logs

Fourteen invented secrets went through sign-in, pairing, tunnel, voice and quota keys, webhooks and OAuth with request logging on. None reached `server.log` or the command's log. The old server wrote one, the webhook key in the address. Terminals do not see the server's password on either.

## Another user of the same computer

With the usual file mask 022 and the default profile folder, no file of the profile can be opened by another user. Files the old server wrote as 644 inside the closed folder are 600 now. The side ports of Blood ask for a key. The Git socket is private. The internal tool socket takes only the process the server started, by reading.

## Not confirmed

- Windows paths to foreign network servers (`b863d2e5ee`, `e1f12e4bdf`) were only read. A page cannot name an unknown server, which is the intent. By the same rule the owner could not browse a network share before it is a project, and the old server allowed it.
- Windows and macOS: file rights, restart and replacement of a server.
- A profile folder that belongs to another user (`3cc2009d89`).
- Visitors with a one-time tunnel link were not asked again here, see `signin.md` and `doors.ts`.
- Real tunnel providers, relay, accounts and push services.

Already decided and not repeated: open connections end at once after signing out everywhere, replacing the key or a relay ban, and `GET /api/credential` answers 403 to everybody.
