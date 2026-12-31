# Provider configuration

Plans the non-secret provider settings that the web server handles in `packages/web/server/lib/opencode/providers.ts`. It has no effects: the host reads the layers, applies `Plan.changes` and returns `Plan.body`.

| Function | Route |
|---|---|
| `toggle` | `PUT /api/provider/:id/disabled` |
| `source` | `GET /api/provider/:id/source` |
| `machine_source` | `GET /api/provider/:id/source/machine` |
| `labels` | `GET /api/provider/:id/labels/machine` |
| `save` | `PUT /api/provider` |
| `removal_check` | `GET /api/provider/:id/removal-check` |
| `remove` | `DELETE /api/provider/:id/auth?scope=` |

## Host contract

Give each layer its absolute path and decoded JSONC. Use an empty object for a missing file and leave `path` empty for a layer that does not apply. Set `invalid` for a file that does not parse. `overlay` is `opencode.jsonc` when `opencode.json` also exists. For removal, pass the other files OpenCode merges in `extra` and set `blocked` when one exists outside the host's authority. Write `changes` with `occomposer.edit_config`, which keeps comments and unrelated keys.

For `labels`, pass every merged file in OpenCode's order, lowest first, and seal the revision with a key the client never sees. Its input contains the raw entry, secrets included. The reply holds only names, limits, prices and other fields the paired editor shows.

## Differences from the web server

The host cannot see the credential store, so:

- `source` omits `sources.auth`. The app does not read it.
- `save` without `env` needs the caller's `hasCredential: true`. Otherwise it answers 503 `credential_check_unavailable`.
- `remove` with `scope=machine` and no checkout answers 503, because that also deletes accounts.

A key, password, header value or client certificate key written into the config counts as a secret. A `{env:...}` or `{file:...}` reference does not. `save` refuses new secrets with 403 `provider_secret_refused`. `save` and `remove` refuse an entry that already holds one with 409 `provider_secret_fields`. `source` leaves the values out and adds `secretFieldsHidden: true`. `toggle` works for every provider.

The web server also writes `.openchamber.backup`. This host does not.
