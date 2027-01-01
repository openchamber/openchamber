# files, terminal and preview: old server at ee5b826bb2 against Blood

656 scenes, 5286 steps. Old against old: 5286 steps, 2 differences. Old against new: 2 differences. Another 62 requests went to neighbouring addresses.

| Address | Result | Requests | Answered | Statuses of the old server |
|---|---|---|---|---|
| `POST /api/browser-control/active` | same | 25 | 4 | 200 400 401 403 409 413 |
| `POST /api/browser-control/capture-result` | same | 19 | 7 | 200 400 401 403 |
| `POST /api/browser-control/claim` | same | 18 | 5 | 200 400 401 403 413 |
| `POST /api/browser-control/result` | same | 25 | 11 | 200 400 401 403 413 |
| `GET /api/browser-control/uploads/{}/{}` | same | 19 | 12 | 200 401 404 |
| `GET /api/dev-servers` | same | 12 | 9 | 200 401 |
| `WS /api/dev-tunnel` | same | 23 | 8 | 101 400 401 403 |
| `POST /api/fs/clone` | same | 80 | 9 | 200 400 401 403 409 500 |
| `POST /api/fs/create` | same | 113 | 13 | 200 400 401 403 409 500 |
| `POST /api/fs/delete` | same | 113 | 56 | 200 400 401 403 500 |
| `GET /api/fs/directory-stat` | same | 101 | 19 | 200 400 401 403 404 500 |
| `POST /api/fs/directory-stats` | same | 91 | 62 | 200 400 401 403 |
| `POST /api/fs/exec` | 1 requests differ | 123 | 40 | 200 400 401 403 500 |
| `GET /api/fs/exec/{}` | 1 requests differ | 13 | 9 | 200 401 404 |
| `GET /api/fs/find-by-name` | same | 122 | 36 | 200 400 401 500 |
| `GET /api/fs/find-in-files` | same | 184 | 106 | 200 400 401 500 |
| `GET /api/fs/git-dirs` | same | 88 | 12 | 200 400 401 404 500 |
| `GET /api/fs/home` | same | 10 | 7 | 200 401 |
| `GET /api/fs/list` | same | 120 | 52 | 200 400 401 403 404 500 |
| `POST /api/fs/mkdir` | same | 117 | 29 | 200 400 401 403 500 |
| `POST /api/fs/preview` | same | 160 | 69 | 200 400 401 403 404 500 |
| `GET /api/fs/preview/{}/{}` | same | 63 | 39 | 200 206 400 403 404 416 500 |
| `GET /api/fs/raw` | same | 590 | 348 | 200 206 400 401 403 404 416 500 |
| `GET /api/fs/read` | same | 456 | 242 | 200 304 400 401 403 404 500 |
| `POST /api/fs/rename` | same | 179 | 52 | 200 400 401 403 404 409 500 |
| `GET /api/fs/reveal` | same | 9 | 6 | 200 401 |
| `POST /api/fs/reveal` | same | 82 | 0 | 400 401 403 404 500 |
| `POST /api/fs/reverted-folders/check-restore` | same | 50 | 0 | 400 401 403 501 |
| `POST /api/fs/reverted-folders/remove` | same | 48 | 12 | 200 400 401 403 |
| `GET /api/fs/search` | same | 130 | 110 | 200 400 401 404 |
| `GET /api/fs/stat` | same | 452 | 243 | 200 400 401 403 404 500 |
| `POST /api/fs/upload` | same | 164 | 49 |  200 400 401 403 404 409 413 415 500 |
| `POST /api/fs/write` | same | 139 | 55 | 200 400 401 403 409 422 500 |
| `POST /api/openchamber/sessions/{}/markdown-image-grants` | same | 57 | 22 | 200 400 401 403 404 413 503 |
| `DELETE /api/terminal/{}` | same | 12 | 6 | 200 401 403 404 |
| `POST /api/terminal/{}/appearance` | same | 23 | 16 | 200 400 401 403 404 |
| `POST /api/terminal/{}/resize` | same | 49 | 15 | 200 400 401 403 404 |
| `POST /api/terminal/{}/restart` | same | 34 | 15 | 200 400 401 403 404 |
| `POST /api/terminal/create` | same | 307 | 206 | 200 400 401 403 429 |
| `POST /api/terminal/force-kill` | same | 156 | 149 | 200 400 401 403 |
| `GET /api/terminal/sessions` | same | 100 | 97 | 200 401 |
| `GET /api/terminal/shells` | same | 10 | 7 | 200 401 |
| `POST /api/terminal/touch` | same | 18 | 12 | 200 400 401 403 |
| `WS /api/terminal/ws` | same | 69 | 50 | 101 401 403 |

## What differs

- `POST /api/fs/exec {"commands":["echo before; (sleep 4; echo late > late.txt) & sleep 30","echo after"],"cwd":"/p/project`, answer.body.results.0.error: old `"Command timed out after 2500ms"`, new `"Command timed out after 2500.0ms"`
- `GET /api/fs/exec/{{slow}}`, answer.body.results.0.error: old `"Command timed out after 2500ms"`, new `"Command timed out after 2500.0ms"`
