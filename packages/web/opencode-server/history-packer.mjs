import { createHash } from 'node:crypto';
import {
  createUnpacker, encodePack, packJson, packMarker, splitMedia,
  PACK_CHARS, PACK_REF_TABLE, PACK_SCHEMA, PACK_STATE_TABLE, PACK_TABLE,
} from './history-pack.mjs';

const LEVEL = 12;
const COLD_AFTER_MS = 3 * 60 * 60 * 1000;

class RowChanged extends Error {}

const transaction = (db, work) => {
  db.exec('BEGIN IMMEDIATE');
  try {
    const result = work();
    db.exec('COMMIT');
    return result;
  } catch (error) {
    if (db.isTransaction) db.exec('ROLLBACK');
    throw error;
  }
};

const hasTable = (db, name) => db.prepare("SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = ?").get(name) !== undefined;

/** The texts OpenCode's search triggers read out of a row in SQL. They stay in the row, or search would index markers. */
const searchedTexts = (type, value) => {
  if (type === 'user') return [value.text];
  if (type === 'compaction') return [value.summary];
  if (type === 'text') return [value.text];
  if (type !== 'assistant' || !Array.isArray(value.content)) return [];
  return value.content.filter((part) => part?.type === 'text').map((part) => part.text);
};

const packRow = (row, put) => {
  let value;
  try {
    value = JSON.parse(row.data);
  } catch {
    return row.data;
  }
  if (value === null || typeof value !== 'object') return row.data;
  const searched = searchedTexts(row.type, value);
  const kept = new Set(searched.filter((text) => typeof text === 'string').map((text) => JSON.stringify(text)));
  const literals = [];
  const probe = packJson(row.data, (literal) => `${literals.push(literal) - 1}`, kept);
  if (probe === row.data) return row.data;
  // A text escaped differently than JSON.stringify writes it slips past `kept`.
  const after = searchedTexts(row.type, JSON.parse(probe));
  if (after.some((text, index) => text !== searched[index])) return row.data;
  const markers = literals.map(put);
  let next = 0;
  return packJson(row.data, () => markers[next++], kept);
};

const v2Rows = (db) => {
  const messages = db.prepare('SELECT id, seq, type, data FROM session_message WHERE session_id = ? AND seq > ? ORDER BY seq LIMIT 1');
  const parts = db.prepare('SELECT ordinal, type, data FROM session_part WHERE message_id = ? ORDER BY ordinal');
  const updateMessage = db.prepare('UPDATE session_message SET data = ? WHERE id = ? AND data = ?');
  const updatePart = db.prepare('UPDATE session_part SET data = ? WHERE message_id = ? AND ordinal = ? AND data = ?');
  return function* (sessionID, afterSeq) {
    for (let seq = afterSeq; ;) {
      const message = messages.get(sessionID, seq);
      if (!message) return;
      seq = message.seq;
      const rows = [{ type: message.type, data: message.data, save: (next) => updateMessage.run(next, message.id, message.data) }];
      for (const part of parts.all(message.id)) {
        rows.push({ type: part.type, data: part.data, save: (next) => updatePart.run(next, message.id, part.ordinal, part.data) });
      }
      yield { seq, rows };
    }
  };
};

const v1Rows = (db) => {
  const ids = db.prepare('SELECT id FROM message WHERE session_id = ? ORDER BY time_created, id');
  const message = db.prepare('SELECT data FROM message WHERE id = ?');
  const parts = db.prepare('SELECT id, data FROM part WHERE message_id = ? ORDER BY id');
  const updateMessage = db.prepare('UPDATE message SET data = ? WHERE id = ? AND data = ?');
  const updatePart = db.prepare('UPDATE part SET data = ? WHERE id = ? AND data = ?');
  return function* (sessionID) {
    for (const { id } of ids.all(sessionID)) {
      const row = message.get(id);
      if (!row) continue;
      const rows = [{ data: row.data, save: (next) => updateMessage.run(next, id, row.data) }];
      for (const part of parts.all(id)) rows.push({ data: part.data, save: (next) => updatePart.run(next, part.id, part.data) });
      yield { seq: 0, rows };
    }
  };
};

/**
 * Packs the history of sessions nobody touched for a while. Each step is one short transaction that adds a pack and
 * swaps the rows that use it, only while those rows still hold the text that was packed, so stopping at any moment
 * or a message arriving meanwhile loses nothing.
 */
export const createHistoryPacker = (db, { now = Date.now, coldAfterMs = COLD_AFTER_MS, pause = async () => {} } = {}) => {
  db.exec(PACK_SCHEMA);
  const readV2 = v2Rows(db);
  const readV1 = hasTable(db, 'message') && hasTable(db, 'part') && hasTable(db, 'session') ? v1Rows(db) : undefined;
  const cold = db.prepare(`
    SELECT s.id, s.time_updated AS updated, coalesce(p.seq, -1) AS seq, p.session_id IS NULL AS fresh
    FROM session_v2 AS s LEFT JOIN ${PACK_STATE_TABLE} AS p ON p.session_id = s.id
    WHERE s.time_updated < ? AND (p.session_id IS NULL OR s.time_updated > p.time_updated)
    ORDER BY s.time_updated`);
  // OpenCode 2 never reads these again. A 1.x session changed after the import may still be imported from its rows.
  const legacyOnly = readV1 && hasTable(db, 'kv') ? db.prepare(`
    SELECT id, time_updated AS updated, -1 AS seq, 1 AS fresh FROM session
    WHERE id NOT IN (SELECT id FROM session_v2) AND id NOT IN (SELECT session_id FROM ${PACK_STATE_TABLE})
      AND time_updated <= (SELECT time_updated FROM kv WHERE key = 'migration.v1-v2' AND json_extract(value, '$.phase') = 'completed')`) : undefined;
  const insertPack = db.prepare(`INSERT INTO ${PACK_TABLE} (session_id, bytes, data) VALUES (?, ?, ?)`);
  const insertMedia = db.prepare(`INSERT INTO ${PACK_TABLE} (hash, head, bytes, data) VALUES (?, ?, ?, ?)`);
  const findMedia = db.prepare(`SELECT id FROM ${PACK_TABLE} WHERE hash = ?`);
  const insertRef = db.prepare(`INSERT OR IGNORE INTO ${PACK_REF_TABLE} (session_id, pack_id) VALUES (?, ?)`);
  const saveState = db.prepare(`INSERT INTO ${PACK_STATE_TABLE} (session_id, seq, time_updated) VALUES (?, ?, ?)
    ON CONFLICT (session_id) DO UPDATE SET seq = excluded.seq, time_updated = excluded.time_updated`);

  const packRows = async (session, source) => {
    const known = new Map();
    let batch;
    const begin = () => { batch = { literals: [], chars: 0, media: new Map(), rows: [], fresh: [] }; };
    begin();
    const flush = async () => {
      const { literals, chars, media, rows, fresh } = batch;
      begin();
      if (rows.length === 0) return;
      const data = literals.length > 0 ? encodePack(literals, LEVEL) : undefined;
      transaction(db, () => {
        const pack = data && Number(insertPack.run(session.id, chars, data).lastInsertRowid);
        for (const [hash, item] of media) {
          const key = Buffer.from(hash, 'latin1');
          item.id = findMedia.get(key)?.id ?? Number(insertMedia.run(key, item.head, item.data.length * 2, item.data).lastInsertRowid);
          insertRef.run(session.id, item.id);
        }
        for (const entry of fresh) {
          entry.marker = entry.media ? packMarker(entry.media.id, 0) : packMarker(pack, entry.index);
          entry.media = undefined;
        }
        for (const { row, entries } of rows) {
          let next = 0;
          const packed = packRow(row, () => entries[next++].marker);
          if (Number(row.save(packed).changes) !== 1) throw new RowChanged(session.id);
        }
      });
      await pause();
    };
    const place = (literal) => {
      const hash = createHash('sha256').update(literal).digest('latin1');
      const seen = known.get(hash);
      if (seen) return seen;
      const entry = {};
      const media = splitMedia(literal);
      if (media) {
        batch.media.set(hash, media);
        batch.chars += media.data.length;
        entry.media = media;
      } else {
        entry.index = batch.literals.push(literal) - 1;
        batch.chars += literal.length;
      }
      known.set(hash, entry);
      batch.fresh.push(entry);
      return entry;
    };
    let last = session.seq;
    for (const { seq, rows } of source) {
      last = seq;
      for (const row of rows) {
        const entries = [];
        const probe = packRow(row, (literal) => { entries.push(place(literal)); return ''; });
        if (entries.length > 0 && probe !== row.data) batch.rows.push({ row, entries });
      }
      if (batch.chars >= PACK_CHARS) await flush();
    }
    await flush();
    return last;
  };

  const packSession = async (session) => {
    try {
      const seq = await packRows(session, readV2(session.id, session.seq));
      if (readV1 && session.fresh) await packRows(session, readV1(session.id));
      saveState.run(session.id, seq, session.updated);
      return true;
    } catch (error) {
      if (error instanceof RowChanged) return false;
      throw error;
    }
  };

  return {
    async run({ signal, onSession } = {}) {
      let packed = 0;
      for (const session of [...cold.all(now() - coldAfterMs), ...(legacyOnly?.all() ?? [])]) {
        if (signal?.aborted) break;
        if (await packSession(session)) packed++;
        onSession?.(session.id);
      }
      return packed;
    },
    collect: () => collectOrphans(db),
  };
};

const MARKER_ID = /ocpack:1:(\d{1,15}):/g;

/**
 * Removes the packs of deleted sessions. A fork made by an OpenCode without this patch copied its parent's markers,
 * so packs any fork still names stay.
 */
export const collectOrphans = (db) => {
  const legacy = hasTable(db, 'session') ? 'AND session_id NOT IN (SELECT id FROM session)' : '';
  const gone = `session_id NOT IN (SELECT id FROM session_v2) ${legacy}`;
  return transaction(db, () => {
    db.exec(`DELETE FROM ${PACK_STATE_TABLE} WHERE ${gone}; DELETE FROM ${PACK_REF_TABLE} WHERE ${gone};`);
    const orphans = new Set(db.prepare(`
      SELECT id FROM ${PACK_TABLE} WHERE session_id IS NOT NULL AND ${gone}
      UNION ALL SELECT id FROM ${PACK_TABLE} AS p WHERE session_id IS NULL AND NOT EXISTS (SELECT 1 FROM ${PACK_REF_TABLE} WHERE pack_id = p.id)`)
      .all().map((row) => row.id));
    if (orphans.size === 0) return 0;
    for (const table of ['session_message', 'session_part']) {
      const copies = db.prepare(`SELECT data FROM ${table} WHERE session_id IN (SELECT id FROM session_v2 WHERE fork_session_id IS NOT NULL) AND instr(data, 'ocpack:1:') > 0`);
      for (const { data } of copies.iterate()) for (const match of data.matchAll(MARKER_ID)) orphans.delete(Number(match[1]));
    }
    const remove = db.prepare(`DELETE FROM ${PACK_TABLE} WHERE id = ?`);
    for (const id of orphans) remove.run(id);
    return orphans.size;
  });
};

/** Puts every packed value back into its row, for returning to an OpenCode without this patch. */
export const unpackHistory = async (db, { pause = async () => {} } = {}) => {
  if (!hasTable(db, PACK_TABLE)) return;
  const { unpackText } = createUnpacker(db, (message) => { throw new Error(message); });
  const tables = ['session_message', 'session_part', 'message', 'part'].filter((name) => hasTable(db, name));
  for (const table of tables) {
    const rows = db.prepare(`SELECT rowid AS id, data FROM ${table} WHERE rowid > ? AND instr(data, 'ocpack:1:') > 0 ORDER BY rowid LIMIT 50`);
    const update = db.prepare(`UPDATE ${table} SET data = ? WHERE rowid = ? AND data = ?`);
    for (let after = -1; ;) {
      const page = rows.all(after);
      if (page.length === 0) break;
      after = page.at(-1).id;
      transaction(db, () => {
        for (const row of page) {
          if (Number(update.run(unpackText(row.data), row.id, row.data).changes) !== 1) throw new RowChanged(table);
        }
      });
      await pause();
    }
  }
  db.exec(`DROP TABLE ${PACK_TABLE}; DROP TABLE ${PACK_REF_TABLE}; DROP TABLE ${PACK_STATE_TABLE};`);
};
