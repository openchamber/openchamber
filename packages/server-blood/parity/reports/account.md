# Account

40 addresses, 604 requests. Written by `account/run.ts --report`.

Besides the answers the scenes compare the files of both computers, the requests to the account service, what the
account holds after it is opened with the keys, and the events.

| Method | Address | Requests | Asked by | Answers | Differences |
|---|---|---|---|---|---|
| GET | `/api/openchamber-account/accounts/{}/avatar` | 15 | owner, device, none | 200 ×6, 401 ×2, 404 ×7 | none |
| POST | `/api/openchamber-account/accounts/{}/connect-grant` | 17 | owner, device, none | 200 ×3, 400 ×2, 401 ×5, 403 ×7 | none |
| DELETE | `/api/openchamber-account/accounts/{}/keys/draft` | 8 | owner, device, none | 200 ×3, 401 ×2, 404 ×3 | none |
| GET | `/api/openchamber-account/accounts/{}/keys/draft` | 10 | owner, device, none | 200 ×2, 400 ×1, 401 ×2, 404 ×5 | none |
| POST | `/api/openchamber-account/accounts/{}/keys/draft/confirm` | 15 | owner, device, none | 200 ×2, 400 ×6, 401 ×2, 404 ×3, 409 ×1, 410 ×1 | none |
| DELETE | `/api/openchamber-account/accounts/{}/keys/enrol` | 7 | owner, device, none | 200 ×2, 401 ×2, 404 ×3 | none |
| POST | `/api/openchamber-account/accounts/{}/keys/enrol` | 10 | owner, device, none | 200 ×2, 400 ×1, 401 ×2, 404 ×3, 409 ×2 | none |
| POST | `/api/openchamber-account/accounts/{}/keys/enrol/match-seen` | 8 | owner, device, none | 200 ×1, 401 ×2, 404 ×3, 409 ×2 | none |
| POST | `/api/openchamber-account/accounts/{}/keys/enrolments/{}/approve` | 12 | owner, device, none | 200 ×5, 401 ×2, 404 ×3, 410 ×2 | none |
| POST | `/api/openchamber-account/accounts/{}/keys/enrolments/{}/check` | 12 | owner, device, none | 200 ×3, 400 ×2, 401 ×2, 404 ×3, 409 ×1, 410 ×1 | none |
| POST | `/api/openchamber-account/accounts/{}/keys/enrolments/{}/deny` | 7 | owner, device, none | 200 ×1, 401 ×2, 404 ×3, 409 ×1 | none |
| POST | `/api/openchamber-account/accounts/{}/keys/enrolments/{}/match` | 8 | owner, device, none | 200 ×2, 401 ×2, 404 ×3, 410 ×1 | none |
| POST | `/api/openchamber-account/accounts/{}/keys/enrolments/{}/match/confirm` | 10 | owner, device, none | 200 ×3, 400 ×1, 401 ×2, 404 ×3, 409 ×1 | none |
| DELETE | `/api/openchamber-account/accounts/{}/keys/invitation` | 7 | owner, device, none | 200 ×2, 401 ×2, 404 ×3 | none |
| POST | `/api/openchamber-account/accounts/{}/keys/invitation` | 9 | owner, device, none | 200 ×3, 401 ×2, 404 ×3, 409 ×1 | none |
| POST | `/api/openchamber-account/accounts/{}/keys/new-kit` | 7 | owner, device, none | 200 ×1, 401 ×2, 404 ×3, 409 ×1 | none |
| POST | `/api/openchamber-account/accounts/{}/keys/rejoin` | 7 | owner, device, none | 200 ×2, 401 ×2, 404 ×3 | none |
| POST | `/api/openchamber-account/accounts/{}/keys/restore` | 12 | owner, device, none | 200 ×2, 400 ×2, 401 ×2, 404 ×3, 409 ×3 | none |
| POST | `/api/openchamber-account/accounts/{}/keys/setup` | 15 | owner, device, none | 200 ×4, 400 ×1, 401 ×2, 404 ×4, 409 ×3, 500 ×1 | none |
| GET | `/api/openchamber-account/accounts/{}/machines` | 13 | owner, device, none | 200 ×2, 400 ×1, 401 ×2, 404 ×4, 502 ×4 | none |
| POST | `/api/openchamber-account/accounts/{}/sign-out` | 12 | owner, device, none | 200 ×9, 400 ×1, 401 ×2 | none |
| GET | `/api/openchamber-account/keys` | 28 | owner, device, none | 200 ×26, 401 ×2 | none |
| POST | `/api/openchamber-account/keys/refresh` | 7 | owner, device, none | 200 ×5, 401 ×2 | none |
| POST | `/api/openchamber-account/refresh` | 23 | owner, device, none | 200 ×21, 401 ×2 | none |
| DELETE | `/api/openchamber-account/sign-in` | 9 | owner, device, none | 200 ×7, 401 ×2 | none |
| POST | `/api/openchamber-account/sign-in` | 38 | owner, device, none | 200 ×19, 400 ×3, 401 ×3, 403 ×1, 413 ×1, 415 ×1, 502 ×9, 503 ×1 | none |
| GET | `/api/openchamber-account/sign-ins` | 8 | owner, device, none | 200 ×6, 401 ×2 | none |
| GET | `/api/openchamber-account/status` | 28 | owner, device, none | 200 ×26, 401 ×2 | none |
| POST | `/api/openchamber-account/sync/confirm-deletes` | 9 | owner, device, none | 200 ×2, 400 ×5, 401 ×2 | none |
| GET | `/api/openchamber-account/sync/conflict` | 12 | owner, device, none | 200 ×2, 401 ×2, 404 ×8 | none |
| POST | `/api/openchamber-account/sync/export` | 11 | owner, device, none | 200 ×3, 400 ×1, 401 ×2, 409 ×4, 502 ×1 | none |
| POST | `/api/openchamber-account/sync/first-sync` | 10 | owner, device, none | 200 ×2, 400 ×6, 401 ×2 | none |
| PUT | `/api/openchamber-account/sync/kinds` | 21 | owner, device, none | 200 ×14, 400 ×4, 401 ×2, 413 ×1 | none |
| POST | `/api/openchamber-account/sync/now` | 38 | owner, device, none | 200 ×31, 400 ×5, 401 ×2 | none |
| GET | `/api/openchamber-account/sync/plan-conflict` | 7 | owner, device, none | 200 ×1, 401 ×2, 404 ×4 | none |
| POST | `/api/openchamber-account/sync/plan-resolve` | 13 | owner, device, none | 200 ×1, 400 ×6, 401 ×2, 409 ×4 | none |
| POST | `/api/openchamber-account/sync/resolve` | 12 | owner, device, none | 200 ×1, 400 ×5, 401 ×2, 409 ×4 | none |
| POST | `/api/openchamber-account/sync/retire` | 12 | owner, device, none | 200 ×3, 400 ×6, 401 ×2, 502 ×1 | none |
| GET | `/api/openchamber-account/sync/status` | 25 | owner, device, none | 200 ×23, 401 ×2 | none |
| POST | `/api/openchamber-account/wake` | 15 | owner, device, none | 202 ×1, 400 ×3, 401 ×2, 404 ×6, 429 ×1, 502 ×2 | none |

## Sign-in with the real service

Not done yet. Everything above ran against a stand-in, and nobody has sent a request to the real service. The steps
below are for the session on the Mac and for the person whose account it is. The person approves in the browser; the
session does the rest with requests. Part 1 uses the person's own account and stops before sync. Part 2 checks sync and
needs a second account with nothing in it.

### What a signed-in test profile can change

| Step | What goes to the account | What changes for the person |
|---|---|---|
| Sign in | name, system, version and install id of the device; a heartbeat every few minutes with its addresses; the public key of its relay | one more row in the list of devices and machines |
| Wait, signed in | reads the key status, devices and machines | nothing |
| Sign out | `DELETE /v1/devices/self` | the row goes away |
| Join the encrypted storage (`keys/enrol` and an approval on another device) | a new signed list of devices | the test profile can read everything, with provider keys and sign-ins |
| Sync after joining | what only the test profile has; its answers to conflicts | files of the test profile appear on the other devices |
| Sign out after joining | the same `DELETE` | the other devices make a new key and write every synced item again |

Sync starts only when the profile holds the account keys. Without them it sends nothing to `/v1/sync` and
`POST /sync/now` answers 400. An empty profile that did join would delete nothing: a delete needs an item this device
had synced before. Where both sides have different content it takes the account's or waits for a choice. It is still not
worth trying on a real account, because joining and leaving write to it and the real sign-ins land in a test folder.

Measured on the stand-in with a second computer that held data: after a sign-in of 75 seconds and a sign-out, the
keys, all synced items and the files of the other computer were the same bytes. After joining with every kind switched
off and leaving, the key went from generation 1 to 2 and all five kinds with data were written again with the same
content. The commands of both parts below were played on Linux against the stand-in as well.

How the real service treats two devices with one install id is unknown, so the steps use a home folder of their own
and a new id. What else it does with a new device, such as sending a mail, is unknown too.

### Never on the person's own account

- `keys/setup`, `keys/draft/confirm`, `keys/enrol`, `keys/restore`, `keys/rejoin`, `keys/new-kit`, anything else under
  `keys/` except reading `GET /keys`.
- `sync/first-sync`, `sync/retire`, `sync/confirm-deletes`, `sync/kinds`.
- `openchamber host`: it signs in and goes on to join by itself.
- Approving the test device on a phone or another computer if it ever asks for that.
- Turning sync off through `policy.json`: on a Mac that file is for the whole computer and would stop the person's own
  app too.

### Preparation

Run everything in one `/bin/bash` window. `OC` is the command from the package under test. `API` is the service the
person's own app uses; its `GET /status` names it in `apiHost`.

```bash
OC=/full/path/to/bin/openchamber
API=https://api.openchamber.dev
ROOT=$(mktemp -d "$HOME/oc-check.XXXXXX")
up() { # profile, port
  mkdir -p "$ROOT/$1/home" "$ROOT/$1/data" "$ROOT/$1/tmp"
  env -i PATH=/usr/bin:/bin HOME="$ROOT/$1/home" TMPDIR="$ROOT/$1/tmp" OPENCHAMBER_DATA_DIR="$ROOT/$1/data" \
    OPENCODE_SKIP_START=true OPENCODE_PORT=9 OPENCHAMBER_ACCOUNT_API_URL="$API" \
    "$OC" serve --foreground --host 127.0.0.1 --port "$2" > "$ROOT/$1/server.log" 2>&1 &
  echo $! > "$ROOT/$1/pid"
  until curl -sf "http://127.0.0.1:$2/health" > /dev/null; do kill -0 "$(cat "$ROOT/$1/pid")" || return 1; sleep 1; done
}
ask() { # port, method, path, body
  curl -s -m 60 -X "$2" -H 'content-type: application/json' ${4:+--data "$4"} "http://127.0.0.1:$1/api/openchamber-account$3"; echo
}
field() { grep -o "\"$1\":\"[^\"]*\"" | head -1 | cut -d'"' -f4; }
signin() { ask "$1" POST /sign-in "{\"installId\":\"$(uuidgen)\"}"; }
```

The separate `HOME` matters as much as the data folder: the install id, skills, Git names and the settings of OpenCode
live there. OpenCode is not started. Never print `openchamber-account.json` while signed in: it holds the token.

### Part 1: the person's own account, no sync

1. The person opens the list of devices on the account page and counts them.
2. `up one 39417`, then `ask 39417 GET /status`. Expect `available` true, `accounts` empty.
3. `signin 39417`. Give the person `verificationUriComplete` and `userCode`. They compare the code on the page and
   approve within ten minutes. To give up, run `ask 39417 DELETE /sign-in`. A 503 means the service does not take
   sign-ins yet: stop here.
4. `ask 39417 GET /status` until `signIn` is null. Check:
   - `accounts` has one entry with the person's address, `reachable` is true;
   - `machine.instanceId` is filled and `machine.relay` is `claimed`, within half a minute.
5. `ID=$(ask 39417 GET /status | field id)`, then `ask 39417 GET "/accounts/$ID/machines"`. Every device from step 1 is
   there, and one more with `"current":true`.
6. `ask 39417 GET /keys`. Expect `needs-enrolment`, or `needs-setup` if the person never turned storage on. Anything
   else: go to step 8 at once.
7. `ask 39417 GET /sync/status`. Expect `"configured":false`. Nothing may arrive from sync in this part.
8. `ask 39417 POST "/accounts/$ID/sign-out"`. Expect `{"revoked":true}`. Then `GET /status` shows no accounts.
9. If it said `false`, the service has not confirmed. Keep the server running and repeat `ask 39417 POST /refresh` until
   `grep -c oc_app_ "$ROOT/one/data/openchamber-account.json"` prints 0. Deleting the folder earlier leaves a live token
   and a dead row. If it does not help, the person removes the newest device on the account page.
10. The person looks at the list again: the same devices as in step 1, and their own app still says signed in.
11. `kill "$(cat "$ROOT/one/pid")"`, then `rm -r "$ROOT/one"`.

### Part 2: sync, on a second account with nothing in it

The person makes a new account with another address and signs in to it in a private browser window. Two test profiles
then play two computers.

1. `up a 39418`, `signin 39418`, approve in the private window.
2. Stop and sign out unless `ask 39418 GET /status` shows the second address and `ask 39418 GET /keys` says
   `needs-setup`. `needs-enrolment` means the account already holds data.
3. Make the storage. The kit is a secret of the empty account, so keep it out of reports.

   ```bash
   A=$(ask 39418 GET /status | field id)
   KIT=$(ask 39418 POST "/accounts/$A/keys/setup" | field kit)
   ask 39418 POST "/accounts/$A/keys/draft/confirm" "{\"check\":\"${KIT: -4}\"}"
   mkdir -p "$ROOT/a/home/.config/opencode/snippet"
   echo 'from a' > "$ROOT/a/home/.config/opencode/snippet/check.md"
   ```

4. `up b 39419`, `signin 39419`, approve in the same private window, then let the first profile admit the second:

   ```bash
   CODE=$(ask 39419 POST "/accounts/$A/keys/enrol" '{}' | field code)
   sleep 5
   WAITING=$(ask 39418 GET /keys | grep -o '"pendingEnrolments":\[{[^]]*' | field id)
   ask 39418 POST "/accounts/$A/keys/enrolments/$WAITING/approve" "{\"code\":\"$CODE\"}"
   ```

5. Within a minute both say `ready` in `GET /keys`, and `GET /sync/status` has `"configured":true` with every kind
   `idle` and `ssh-keys` `disabled`, which is its default.
6. `cat "$ROOT/b/home/.config/opencode/snippet/check.md"` prints `from a`. Change it there to `from b`; the first
   profile has it within a minute. Delete it in the first; it goes away in the second.
7. Sign out `b`, then `a`, as in steps 8 and 9 of part 1. Stop both servers and delete `"$ROOT"`.
8. The person deletes the second account on the account page.
