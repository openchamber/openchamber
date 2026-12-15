import { SessionLegacy } from "@opencode/schema/session-legacy"

// SQLite stores the most recent projection, not the stream that produced it.
// Never use a final value for a part still in flight at the replay boundary.
function atBoundary(part, updated, end) {
  if (updated < end) return part
  if (part.type === "text") return { type: "text", text: "" }
  const time = { created: part.time?.created }
  if (part.type === "reasoning") return { type: "reasoning", text: "", time }
  const { id, name } = part
  if (part.time.ran < end) {
    time.ran = part.time.ran
    return { type: "tool", id, name, time, state: { status: "running", input: part.state.input, metadata: {} } }
  }
  return { type: "tool", id, name, time, state: { status: "streaming", input: "" } }
}

export function history(db, index, nshIds, cutoffMs, mapPath) {
  const parts = db.prepare(`SELECT data,time_created,time_updated FROM session_part
    WHERE message_id=? AND time_created<? ORDER BY ordinal`)
  const one = db.prepare("SELECT * FROM session_message WHERE session_id=? AND id=?")
  const pages = new Map()
  for (const order of ["ASC", "DESC"]) {
    for (const typed of [true, false]) {
      const indexName = typed ? "session_message_session_type_seq_idx" : "session_message_session_seq_idx"
      pages.set(`${order}:${typed}`, db.prepare(`SELECT * FROM session_message INDEXED BY ${indexName}
        WHERE session_id=? ${typed ? "AND type=?" : ""} AND seq>? AND seq<=? AND time_created<?
        ORDER BY seq ${order} LIMIT ?`))
    }
  }
  const window = db.prepare(`SELECT * FROM session_message INDEXED BY session_message_session_time_created_id_idx
    WHERE session_id=? AND time_created>=? AND time_created<? ORDER BY time_created,id`)
  const previous = db.prepare(`SELECT * FROM session_message INDEXED BY session_message_session_time_created_id_idx
    WHERE session_id=? AND time_created<? AND type IN ('assistant','idle')
    ORDER BY time_created DESC,id DESC LIMIT 1`)
  const compacting = db.prepare(`SELECT * FROM session_message WHERE session_id=? AND type='compaction'
    AND time_created<? AND time_updated>=? ORDER BY seq`)
  const high = Number.MAX_SAFE_INTEGER

  function project(row, end, replay = false) {
    const { id, type, session_id: sessionID } = row
    let item = { ...JSON.parse(row.data), id, type }
    if (type === "location-switched") {
      item.location.directory = mapPath(item.location.directory)
      if (item.previous) item.previous.location.directory = mapPath(item.previous.location.directory)
    }
    if (row.time_updated >= end && type === "compaction") {
      item = { type, id, time: { created: row.time_created }, reason: item.reason, status: "running", summary: "" }
    }
    if (type === "shell" && end !== high && !(item.time.completed < end)) {
      item = { type, id, shellID: item.shellID, command: item.command, status: "running", time: { created: row.time_created } }
    }
    if (type === "assistant") {
      // OpenCode's withParts appends older inline content after ordinal rows.
      // Inline text has no individual timestamps, so expose it only at settlement.
      const inline = item.content ?? []
      const settled = item.time.completed < end || end === high
      if (!settled) {
        const time = Object.fromEntries(Object.entries(item.time).filter(([, at]) => at < end))
        item = { id, type, time, agent: item.agent, model: item.model }
      }
      const rows = parts.all(id, end)
      item.content = rows.map(p => atBoundary(JSON.parse(p.data), p.time_updated, end))
      if (settled) item.content = item.content.concat(inline)
      if (replay) {
        item.partTimes = rows.map(p => ({ created: p.time_created, updated: p.time_updated }))
        for (const part of inline) item.partTimes.push({
          created: part.time?.created ?? row.time_created, updated: part.time?.completed ?? row.time_updated,
        })
      }
    }
    if (replay) item.sessionID = sessionID
    if (replay && type === "compaction") item.updatedMs = row.time_updated
    return SessionLegacy.message(type, item)
  }

  function lookup(id, mid) {
    const info = index.get(id)
    if (!info || typeof mid !== "string") return
    const row = one.get(id, mid)
    if (row && row.seq <= info.last && row.time_created < info.end) return row
  }
  function message(id, mid) {
    const row = lookup(id, mid)
    if (row) return project(row, index.get(id).end)
  }
  function messages(id, { before, after, type, order, limit = 50 } = {}) {
    const info = index.get(id)
    const cursor = lookup(id, before ?? after)
    if (!info || ((before || after) && !cursor)) return { items: [], hasMore: false }
    const size = Number.isSafeInteger(limit) && limit > 0 ? Math.min(limit, 1000) : 50
    const ascending = order === "asc"
    const page = pages.get(`${ascending ? "ASC" : "DESC"}:${Boolean(type)}`)
    const rows = page.all(id, ...(type ? [type] : []), after ? cursor.seq : -1,
      before ? cursor.seq - 1 : info.last, info.end, size + 1)
    const hasMore = rows.length > size
    if (hasMore) rows.pop()
    if (!ascending) rows.reverse()
    return { items: rows.map(row => project(row, info.end)), hasMore }
  }
  function range(id, start, end) {
    if (!nshIds.has(id) || !(end > start) || start < cutoffMs) return []
    const rows = window.all(id, start, end)
    const prev = previous.get(id, start)
    if (prev?.type === "assistant" && (JSON.parse(prev.data).time.completed ?? high) >= start) rows.unshift(prev)
    rows.unshift(...compacting.all(id, start, start))
    return rows.map(row => project(row, high, true))
  }
  function timeline(start, end) {
    return Array.from(nshIds).flatMap(id => range(id, start, end))
      .sort((a, b) => a.time.created - b.time.created || a.id.localeCompare(b.id))
  }
  return { message, messages, timeline, range }
}
