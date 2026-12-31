import { strict as assert } from "node:assert"
import { DatabaseSync } from "node:sqlite"
import { test } from "node:test"
import { history } from "./history.mjs"
import { desktopSettings, seedSettings } from "./preferences.mjs"

test("replay mirrors only effective desktop preferences and keeps instance projects", () => {
  const instance = { projects: [], themeId: "stale", fontSize: 13 }
  const fields = {
    projects: { value: ["untrusted"] },
    themeId: { value: "shared", surfaces: { desktop: { value: "nord" }, web: { value: "web" } } },
    useSystemTheme: { value: true, surfaces: { desktop: { value: false } } },
    locale: { value: "uk" },
    fontSize: { surfaces: { mobile: { value: 18 } } },
    defaultModel: { value: "irrelevant" },
  }
  const settings = desktopSettings(instance, { version: 1, fields })
  assert.deepEqual(settings, { projects: [], themeId: "nord", useSystemTheme: false, locale: "uk" })
  const seed = seedSettings(settings)
  assert.deepEqual(desktopSettings(seed["settings.json"], seed["preferences.json"]), settings)
  assert.deepEqual(Object.keys(seed["preferences.json"].fields).sort(), ["locale", "themeId", "useSystemTheme"])
  assert.throws(() => desktopSettings(instance, { version: 2, fields }))
  assert.throws(() => desktopSettings(instance, { version: 1, fields: { themeId: { surfaces: { desktop: {} } } } }))
})

test("old inline parts follow ordinal parts, and unfinished content stays out of the initial snapshot", t => {
  const db = new DatabaseSync(":memory:")
  t.after(() => db.close())
  db.exec(`CREATE TABLE session_message(id TEXT PRIMARY KEY, session_id TEXT, type TEXT, seq INTEGER,
    time_created INTEGER, time_updated INTEGER, data TEXT);
    CREATE INDEX session_message_session_seq_idx ON session_message(session_id,seq);
    CREATE INDEX session_message_session_type_seq_idx ON session_message(session_id,type,seq);
    CREATE INDEX session_message_session_time_created_id_idx ON session_message(session_id,time_created,id);
    CREATE TABLE session_part(message_id TEXT, ordinal INTEGER, time_created INTEGER, time_updated INTEGER, data TEXT)`)
  const insert = db.prepare("INSERT INTO session_message VALUES(?,'s',?,?,?,?,?)")
  insert.run("a", "assistant", 1, 1, 4, JSON.stringify({
    time: { created: 1, completed: 4 }, content: [{ type: "text", text: "second", state: { old: true } }],
  }))
  db.prepare("INSERT INTO session_part VALUES('a',0,2,3,?)").run(JSON.stringify({ type: "text", text: "first" }))
  insert.run("b", "assistant", 2, 5, 12, JSON.stringify({
    time: { created: 5, completed: 12 }, content: [{ type: "text", text: "later" }],
  }))
  insert.run("c", "compaction", 3, 8, 16, JSON.stringify({
    time: { created: 8 }, reason: "manual", summary: "later", status: "completed",
  }))
  insert.run("d", "location-switched", 4, 9, 9, JSON.stringify({ time: { created: 9 }, location: { directory: "/source" } }))
  const data = history(db, new Map([["s", { last: 4, end: 10 }]]), new Set(["s"]), 10, () => "/mapped")
  const page = data.messages("s").items
  assert.deepEqual(page[0].content.map(p => p.text), ["first", "second"])
  assert.deepEqual(page[0].content[1].native, { old: true })
  assert.deepEqual(data.message("s", "b").content, [])
  assert.equal(page[2].summary, "")
  assert.deepEqual(page[3].location, { directory: "/mapped" })
  assert.deepEqual(data.timeline(10, 20).map(m => [m.id, m.updatedMs]), [["b", undefined], ["c", 16]])
})
