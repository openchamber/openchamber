# Extensions

43 addresses, 1253 requests in 106 scenes. Written by `extensions/report.ts`.

| Method | Address | Requests | Asked by | Old answers | Differences |
|---|---|---|---|---|---|
| GET | `/api/guest-files/{}/{}` | 22 | owner, device, hub, none | 200 ×15, 403 ×2, 404 ×5 | none |
| GET | `/api/guests` | 61 | owner, device, hub, none | 200 ×57, 401 ×3, 500 ×1 | none |
| POST | `/api/guests` | 60 | owner, device, hub, none | 200 ×8, 201 ×13, 400 ×32, 401 ×1, 409 ×6 | none |
| DELETE | `/api/guests/{}` | 18 | owner, device, hub, none | 204 ×14, 401 ×1, 404 ×3 | none |
| GET | `/api/guests/{}/{}` | 40 | owner, device, hub, none | 200 ×26, 401 ×7, 404 ×7 | none |
| PUT | `/api/guests/{}/capabilities` | 133 | owner, device, hub, none | 200 ×131, 401 ×1, 404 ×1 | none |
| PUT | `/api/guests/{}/enabled` | 44 | owner, device, hub, none | 200 ×41, 401 ×1, 404 ×2 | none |
| POST | `/api/guests/{}/files` | 42 | owner, device, hub, none | 200 ×4, 400 ×34, 401 ×1, 404 ×3 | none |
| PUT | `/api/guests/{}/folders` | 17 | owner, device, hub, none | 200 ×7, 400 ×6, 401 ×1, 404 ×3 | none |
| POST | `/api/guests/{}/frame-grant` | 15 | owner, device, hub, none | 200 ×10, 401 ×1, 404 ×4 | none |
| POST | `/api/guests/{}/generate` | 23 | owner, device, hub, none | 200 ×6, 400 ×12, 401 ×1, 404 ×3, 413 ×1 | none |
| POST | `/api/guests/{}/inline-widgets/action` | 12 | owner, device, hub, none | 200 ×4, 400 ×3, 401 ×1, 404 ×3, 502 ×1 | none |
| POST | `/api/guests/{}/inline-widgets/content` | 32 | owner, device, hub, none | 200 ×9, 400 ×4, 401 ×1, 404 ×17, 502 ×1 | none |
| POST | `/api/guests/{}/mentions/resolve` | 14 | owner, device, hub, none | 200 ×4, 400 ×2, 401 ×1, 404 ×5, 502 ×2 | none |
| POST | `/api/guests/{}/notify` | 25 | owner, device, hub, none | 200 ×9, 400 ×7, 401 ×1, 403 ×2, 404 ×3, 413 ×1, 429 ×2 | none |
| PUT | `/api/guests/{}/notify-enabled` | 13 | owner, device, hub, none | 200 ×8, 400 ×1, 401 ×1, 403 ×1, 404 ×2 | none |
| DELETE | `/api/guests/{}/oauth` | 8 | owner, device, hub, none | 200 ×5, 401 ×1, 404 ×2 | none |
| GET | `/api/guests/{}/oauth/callback` | 19 | owner, device, hub, none | 200 ×3, 400 ×13, 404 ×3 | none |
| PUT | `/api/guests/{}/oauth/client` | 17 | owner, device, hub, none | 200 ×11, 400 ×3, 401 ×1, 404 ×2 | none |
| POST | `/api/guests/{}/oauth/start` | 18 | owner, device, hub, none | 200 ×12, 400 ×3, 401 ×1, 404 ×2 | none |
| GET | `/api/guests/{}/oauth/status` | 35 | owner, device, hub, none | 200 ×29, 401 ×2, 404 ×3, 500 ×1 | none |
| POST | `/api/guests/{}/opencode-plugin/global-config` | 14 | owner, device, hub, none | 200 ×5, 401 ×1, 404 ×5, 409 ×3 | none |
| GET | `/api/guests/{}/opencode-plugin/options` | 21 | owner, device, hub, none | 200 ×15, 401 ×1, 404 ×5 | none |
| PUT | `/api/guests/{}/opencode-plugin/options` | 29 | owner, device, hub, none | 200 ×11, 400 ×11, 401 ×1, 404 ×4, 413 ×1, 503 ×1 | none |
| POST | `/api/guests/{}/request` | 33 | owner, device, hub, none | 200 ×10, 400 ×11, 401 ×1, 404 ×2, 409 ×7, 413 ×1, 502 ×1 | none |
| GET | `/api/guests/{}/service/failure` | 14 | owner, device, hub, none | 200 ×9, 401 ×1, 404 ×4 | none |
| POST | `/api/guests/{}/service/request` | 87 | owner, device, hub, none | 200 ×68, 400 ×12, 401 ×1, 404 ×3, 413 ×1, 502 ×2 | none |
| PUT | `/api/guests/{}/service/sockets` | 12 | owner, device, hub, none | 200 ×5, 400 ×4, 401 ×1, 404 ×2 | none |
| GET | `/api/guests/{}/service/status` | 34 | owner, device, hub, none | 200 ×28, 401 ×1, 404 ×5 | none |
| POST | `/api/guests/{}/service/transfer` | 24 | owner, device, hub, none | 200 ×12, 400 ×5, 401 ×1, 404 ×3, 415 ×2, 502 ×1 | none |
| PATCH | `/api/guests/{}/settings` | 33 | owner, device, hub, none | 200 ×13, 400 ×12, 401 ×1, 403 ×4, 404 ×2, 413 ×1 | none |
| PUT | `/api/guests/{}/settings` | 10 | owner, device, hub, none | 200 ×6, 401 ×1, 404 ×3 | none |
| POST | `/api/guests/{}/storage` | 36 | owner, device, hub, none | 200 ×17, 400 ×17, 401 ×1, 413 ×1 | none |
| WS | `/api/guests/{}/surface/ws` | 10 | owner, device, hub, none | 101 ×6, 401 ×1, 404 ×3 | none |
| POST | `/api/guests/{}/sync-removal/keep` | 10 | owner, device, hub, none | 200 ×1, 401 ×1, 404 ×8 | none |
| PUT | `/api/guests/{}/token` | 27 | owner, device, hub, none | 200 ×7, 400 ×16, 401 ×1, 404 ×3 | none |
| POST | `/api/guests/{}/update` | 15 | owner, device, hub, none | 200 ×3, 400 ×8, 401 ×1, 404 ×3 | none |
| POST | `/api/guests/{}/workflow-reads` | 20 | owner, device, hub, none | 200 ×6, 400 ×4, 401 ×1, 403 ×5, 404 ×4 | none |
| GET | `/api/guests/marks` | 26 | owner, device, hub, none | 200 ×25, 401 ×1 | none |
| POST | `/api/guests/mentions/search` | 12 | owner, device, hub, none | 200 ×11, 401 ×1 | none |
| GET | `/api/guests/sync-removals` | 7 | owner, device, hub, none | 200 ×6, 401 ×1 | none |
| POST | `/api/guests/updates/check` | 12 | owner, device, hub, none | 200 ×10, 400 ×1, 401 ×1 | none |
| POST | `/api/guests/upload` | 26 | owner, device, hub, none | 200 ×1, 201 ×2, 400 ×11, 401 ×1, 409 ×4, 413 ×4, 415 ×3 | none |
