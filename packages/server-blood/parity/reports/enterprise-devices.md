# Enterprise mode and connected devices: old server at ee5b826bb2 against Blood

Run: `parity/daily.sh devices`. It plays 119 scenes against the recorded answers of the old server (`cases/devices.json.gz`). Both servers start from their own command. Differences somebody decided about are in `cases/devices.accepted.tsv`, one reason a line. Anything else fails the check.

Results: *same*, *differs* (named here), *not compared*.

## Enterprise mode

The policy came from a file, from variables, from both, from a file changed while the server runs, and from a broken, empty, unreadable or oversized file.

| What | Result | Note |
|---|---|---|
| Listening on a network address | same | The server refuses by itself. With that check removed on purpose `--host 0.0.0.0` listened, and the scene failed |
| Network closed by policy while the server runs | same | New and open connections from other computers end |
| Tunnel | same | No real tunnel provider was called |
| Relay under policy | differs | Blood leaves the relay when policy closes it and says why. The old server stayed connected until its next start. After policy allows it again Blood is back in about 10 seconds |
| Why the relay cannot be reached | same | 27 causes: no such address, refused, no network, an HTTP answer, a broken or silent one, a closing code, seven certificate faults. Blood leaves out the advice to start Node.js with another option |
| `OPENCHAMBER_RELAY_HOST=off` | same | The server waits until somebody enables the relay or makes a link, and says so |
| A phone kept out by policy makes a link | same | The refusal names the policy |
| Pairing, device kinds | same | A blocked device that asks for a link gets 401 instead of 403 |
| Machines and their keys | same | |
| Providers and keys | same | |
| Account | same | Only what answers without a real account |
| Pages for people, usage reports | same | |
| Updates | differs | Blood asks npm about OpenCode only when it could install it. A real update was not compared |
| Webhooks | same | |
| What the server can do, with a slow OpenCode | same | The first answer comes within a second. Blood learns the rest about a second later than the old server |
| Words of a policy fault | same | File content is never quoted |

## Connected devices

| What | Result | Note |
|---|---|---|
| Profile with devices of the old server | same | Every key works without pairing again |
| File of another version, without one, with damaged rows, empty, not JSON | same | A row that cannot be used is left out |
| Files and folders at 0644, 0664, 0755, 0775 | same | |
| End of a key that is no ISO date | differs | Blood keeps the key closed. The old server never wrote such a date |
| Link, QR content, redeeming, limits | same | |
| What a phone, browser, desktop, machine and stranger may do | same | |
| Chat events, control events, notifications | same | |
| Terminal and dictation sockets | same | Opening and closing. No speech was recognised |
| Revoking while connected | same | |
| The right password after 1100 sign-ins | same | Blood remembers the last 1024 sessions in memory. An older one is read from its signed cookie again, and a page that was still open reconnects |
| Through a tunnel: sockets with an address token, devices and pairing with a session from before the restart | same | Other requests get 401 on both |
| Key that expires, is replaced or loses its issuer, sign out everywhere | differs | Blood also ends the open streams. The old server left them open until they broke |
| Server restart, the device returns by itself | same | Directly and through the relay |
| Phone through the relay | same | With the tunnel client of the app and a relay of the stand, which saw no plain text |
| Signing key, another password | same | |
| Last use of a device without a password | differs | Blood writes it down, the old server did not |

## Faults planted on purpose

Each was built into the server, and the scenes caught all five: a revoked key accepted, the ban on the address removed, network connections left open, the ban on machines removed, secrets accepted over plain HTTP.

## Not compared

- Windows and macOS.
- A profile folder that belongs to another user, such as a container volume.
- Real accounts, tunnel providers, push services and updates.
- Files of the profile that are hard links.
- `connect-url`: the shipped native command does not have it, so on Linux and macOS a device is connected from the app, not from the command.
