import { mkdirSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { setTimeout as delay } from 'node:timers/promises';
import { randomUUID } from 'node:crypto';
import { heavyRunCapacity, pressureReason } from './pressure.js';

const claimWindowMs = 120_000;

export function openHeavyRuns({ dir = join(homedir(), '.openchamber', 'heavy-runs'), timeout = 5000, pressure = pressureReason } = {}) {
  mkdirSync(dir, { recursive: true, mode: 0o700 });
  const db = new DatabaseSync(join(dir, 'queue.sqlite'), { timeout });
  db.exec(`CREATE TABLE IF NOT EXISTS runs (
    id INTEGER PRIMARY KEY, token TEXT NOT NULL UNIQUE, label TEXT NOT NULL,
    session TEXT NOT NULL, pid INTEGER NOT NULL, state TEXT NOT NULL, expires INTEGER NOT NULL DEFAULT 0
  )`);
  db.exec('CREATE TABLE IF NOT EXISTS settings (key TEXT PRIMARY KEY, value INTEGER NOT NULL)');
  const capacity = () => Number(db.prepare("SELECT value FROM settings WHERE key='slots'").get()?.value ?? heavyRunCapacity());
  const remove = db.prepare('DELETE FROM runs WHERE id = ?');
  function transaction<T>(action: () => T): T {
    db.exec('BEGIN IMMEDIATE');
    try {
      for (const row of db.prepare('SELECT id, pid, state, expires FROM runs').all()) {
        if (row.state === 'reserved') {
          if (Number(row.expires) < Date.now()) remove.run(Number(row.id));
        } else {
          try { process.kill(Number(row.pid), 0); } catch (error) {
            const code = error instanceof Error && 'code' in error ? error.code : undefined;
            if (code === 'ESRCH') remove.run(Number(row.id));
            else if (code !== 'EPERM') throw error;
          }
        }
      }
      const result = action();
      db.exec('COMMIT');
      return result;
    } catch (error) { db.exec('ROLLBACK'); throw error; }
  }
  const list = () => db.prepare('SELECT id, label, session, state, pid FROM runs ORDER BY id').all();
  const session = process.env.OPENCODE_SESSION_ID || '';
  return {
    list: () => transaction(list),
    capacity,
    setCapacity(value: number | null) {
      if (value === null) db.prepare("DELETE FROM settings WHERE key='slots'").run();
      else db.prepare("INSERT OR REPLACE INTO settings VALUES ('slots', ?)").run(value);
      return capacity();
    },
    holds: (token: string) => transaction(() => Boolean(db.prepare("SELECT 1 FROM runs WHERE token=? AND state='running'").get(token))),
    close: () => db.close(),
    transfer: (token: string, pid: number) => db.prepare("UPDATE runs SET pid=? WHERE token=? AND state='running' AND pid=?").run(pid, token, process.pid),
    release: (token: string) => db.prepare('DELETE FROM runs WHERE token = ?').run(token),
    claim(token: string) {
      return transaction(() => db.prepare("UPDATE runs SET state='running', pid=?, expires=0 WHERE token=? AND session=? AND state='reserved'")
        .run(process.pid, token, session).changes === 1);
    },
    async acquire(label: string, reserve: boolean, notify: (message: string) => void) {
      const token = randomUUID();
      const id = transaction(() => Number(db.prepare("INSERT INTO runs (token,label,session,pid,state) VALUES (?,?,?,?,'waiting')")
        .run(token, label, session, process.pid).lastInsertRowid));
      let previous = '';
      for (;;) {
        const reason = transaction(() => {
          const rows = list();
          const holders = rows.filter(row => row.state !== 'waiting');
          const first = rows.find(row => row.state === 'waiting');
          if (first?.id !== id) return `behind ${first?.label} (#${first?.id})`;
          if (holders.length >= capacity()) return `for ${holders.map(row => `${row.label} (#${row.id})`).join(', ')}`;
          const reason = pressure();
          if (reason) return `for ${reason} to ease`;
          db.prepare('UPDATE runs SET state=?, expires=? WHERE token=?')
            .run(reserve ? 'reserved' : 'running', reserve ? Date.now() + claimWindowMs : 0, token);
          return null;
        });
        if (!reason) return token;
        if (previous !== reason) notify(`Run #${id} waits ${reason}`);
        previous = reason;
        await delay(1000);
      }
    },
  };
}
