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

# Second review: d265f9d27d to 744c722864

Only changes that touch access. Requested from both running servers on Linux: the packaged command and the old one on invented profiles, and the address matrix with a password, without one and through a tunnel.

## The seven findings above

All seven answer as the old server now.

| # | What was asked again | Result |
|---|---|---|
| 1 | 1100 sign-ins in a row with one browser signed in | All 200. The first browser stays signed in. Above 1024 sessions the open stream of the one idle the longest is closed, its cookie stays good. Sign-out everywhere ends such a cookie too |
| 2 | Two servers with different passwords, started and restarted by the old and the new command in each order | Each keeps its own password, requests without a key get 401 |
| 3 | The key for files on a new profile, after a pairing link, after `connect-url`, after a new identity and after restarts | 200 each time, with the current identity |
| 4 | Variables of the launch folder, another project and an unknown one | Same as old for owner and device. Another machine gets 403 from both |
| 5, 6 | Sockets with an address token, and a session first seen in the tunnel | Same as old in all scenes, tunnel open and closed |
| 7 | A project added without the mark by the owner, a device, another machine, a foreign page and nobody | 200 for the first three and 403, 401 for the rest, on both |

## New findings, both small

| # | Who | Action | Old server | Blood | Conclusion |
|---|---|---|---|---|---|
| 8 | Owner who chose a password for OpenCode in `OPENCODE_SERVER_PASSWORD` or `OPENCODE_PASSWORD` | Connects a client of their own to the OpenCode this server starts | The password they chose works | OpenCode gets a random one | Confirmed, access lost. The chosen port is used by both. `domains/ocprocess/lib.blood`, where the secret is made |
| 9 | Owner who sets `OPENCHAMBER_DIST_DIR` | Names a folder that is a link or does not exist | Starts. Serves the linked pages, or answers 404 for pages while the API works | Does not start | Confirmed, stricter. A real folder whose files are links out of it gets 403 instead of the page. Nobody gains files. `server/access.blood`, the explicit folder |

## The password in the launch record

- **File.** Created with mode 600 under a temporary name and then renamed, so it is never open to others. Nothing else in the profile, the home or the temporary folder held the password. The record goes away with `stop`. Same place and same mode as in the old server.
- **Arguments and logs.** No process had the password in its arguments. Fourteen invented secrets with request logging on: none in the logs of Blood, one in the old server's.
- **A password that cannot be read.** The new command stops nothing and says so. The old command restarted such a server without a password.
- **Password file.** The record names the file. A missing or empty file never opened the server.
- **Automatic start.** `startup enable` with an argument, a variable or a file: the unit has no password, `startup.env` has mode 600, the server started from them asks for the password. A network address without a password is refused by both. Checked with a stand-in for `systemctl`.
- **Older variable.** With `OPENCODE_UI_PASSWORD` a foreground or automatic start of the old server was open. Blood asks for the password. Safer and kept, although the command still prints that the interface is unsecured.
- **An existing profile folder keeps its mode**, as in the old server. In a folder of mode 755 one file of Blood can be read by others, the list of trusted folders. The old server left nine, the message index among them.

## Restart after a crash and the OpenCode that stays

- After a kill the server came back with the same password, address and sessions: password from an argument, a variable and a file, network address, API only, foreground.
- When another program took the port meanwhile, the server tried ten times and stopped.
- OpenCode is taken over only if it belongs to this user and was started with the secret of this launch. Another user cannot pass off a process as ours, by reading.
- Its password is in no argument. It is in the environment of the process, which other users cannot read.

## Events, locks, redirects, attachments

- **Account events** went to every open stream in the old server, with no choice by role, and do so now. The matrix shows that the same callers can open the streams. Recipients compared by reading.
- **Tunnel and no password.** About 20,000 answers: no address opened, none closed except those in the tables.
- **Phone, policy and relay refusals.** 43 scenes, 9266 steps: no difference in access beyond what is already decided.
- **Locks of settings.** A lock is removed only after its owner has let go of it. By reading.
- **Redirects.** Authorization, cookie and proxy credentials are dropped at the first foreign hop and stay dropped. By reading, with a unit test of the owner that was not run here.
- **Attachments of GitLab.** Only pictures and videos, with the headers that forbid scripts. By reading.

## Still not confirmed

- Windows: the password record inherits the rights of the profile folder, as the old one did. Read only.
- macOS: taking over OpenCode after a crash, start through launchd.
- A start by a real systemd, and `startup enable` from a pnpm installation, which its owner checks.
- Taking over the real OpenCode was played with a stand-in program.
