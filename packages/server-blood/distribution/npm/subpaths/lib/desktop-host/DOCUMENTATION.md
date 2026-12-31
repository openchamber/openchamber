# Desktop host

- `/api/desktop/work` sends one byte per state: 0 idle, 1 working, 2 unknown, 3 heartbeat.
- A session whose pending requests cannot be read stays out of the result, so it remains unconfirmed.
- Working sessions are read before and after background jobs. A session that starts or ends in between still counts.
- `environment/store-powershell.ts` checks the Windows app alias because the desktop app cannot see Store installations on PATH.
- `data-dir-migration.ts` removes a partial copy. Otherwise it would hide the original on the next start.
