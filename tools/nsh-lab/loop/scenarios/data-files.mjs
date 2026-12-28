// SQLite, Parquet and a CSV over the text limit open as tables; a damaged database says that it can't be read.
import { mkdirSync, readFileSync, writeFileSync } from "node:fs"
import { join } from "node:path"
import { DatabaseSync } from "node:sqlite"

// packages/nsh/tests/fixtures/data-files/types.parquet: the played checkout has no tests folder.
const PARQUET = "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"

const parquet = (path) => writeFileSync(path, Buffer.from(PARQUET, "base64"))
const database = (path) => {
  const file = new DatabaseSync(path)
  file.exec("CREATE TABLE orders(id INTEGER PRIMARY KEY, name TEXT, amount REAL); INSERT INTO orders(name, amount) VALUES('Order A', 10.5), ('Order B', 20.25), ('Замовлення В', NULL); CREATE VIEW large AS SELECT * FROM orders WHERE amount > 15;")
  file.close()
}
const largeCsv = (path) => {
  const rows = Array.from({ length: 600_000 }, (_, row) => `${row},"Order, ${row}"`)
  writeFileSync(path, `id,name\n${rows.join("\n")}\n`)
}
const damaged = (path) => {
  database(path)
  writeFileSync(path, readFileSync(path).fill(0x5a, 100))
}

const file = (name, path, write, wanted) => ({
  name,
  setup: ({ state }) => {
    mkdirSync(join(state.project, "loop"), { recursive: true })
    write(join(state.project, "loop", path))
  },
  query: ({ state }) => `?session=${state.sessions.main}`,
  run: async (side, { note, shot, wait }) => {
    await side.waitText("виправ у retry.ts", { timeoutMs: 30_000 }); await wait(1000)
    await side.click({ label: "Files" }); await wait(1500)
    await side.click({ text: "loop" }); await wait(800)
    await side.click({ text: path })
    const read = async () => (await side.texts()).map(({ text, box }) => ({ text: text?.trim() ?? "", box })).filter(({ text, box }) => box.x > 700 && wanted.test(text)).map(({ text }) => text.match(wanted)[0]).sort()
    let found = []
    for (let tries = 0; found.length === 0 && tries < 40; tries += 1) {
      await wait(1000)
      found = await read()
    }
    if (found.length === 0) throw Error("the file did not open")
    await wait(1000)
    note("texts", (await read()).slice(0, 12))
    await shot("file")
  },
})

export const scenarios = [
  file("database", "orders.sqlite", database, /^(Order [AB]|10\.5|20\.25|Замовлення В)$/),
  file("parquet", "types.parquet", parquet, /^(id|bool_col|tinyint_col|6|7)$/),
  file("large csv", "large.csv", largeCsv, /^Order, [0-5]$/),
  file("damaged database", "damaged.sqlite", damaged, /^This file can't be read as data\. It may be/),
]
