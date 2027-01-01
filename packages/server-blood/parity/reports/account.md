# Account

40 addresses, 599 requests. Written by `account/run.ts --report`.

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
| POST | `/api/openchamber-account/refresh` | 20 | owner, device, none | 200 ×18, 401 ×2 | none |
| DELETE | `/api/openchamber-account/sign-in` | 9 | owner, device, none | 200 ×7, 401 ×2 | none |
| POST | `/api/openchamber-account/sign-in` | 38 | owner, device, none | 200 ×19, 400 ×3, 401 ×3, 403 ×1, 413 ×1, 415 ×1, 502 ×9, 503 ×1 | none |
| GET | `/api/openchamber-account/sign-ins` | 8 | owner, device, none | 200 ×6, 401 ×2 | none |
| GET | `/api/openchamber-account/status` | 27 | owner, device, none | 200 ×25, 401 ×2 | none |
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
