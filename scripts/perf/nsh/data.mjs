import { createHash } from "node:crypto"
import { mkdirSync, realpathSync, statfsSync, statSync, writeFileSync } from "node:fs"
import { homedir } from "node:os"
import { join } from "node:path"
import { DatabaseSync } from "node:sqlite"
import { history } from "./history.mjs"

const digest = value => createHash("sha256").update(value).digest("hex")
const parse = value => value ? JSON.parse(value) : undefined
const high = Number.MAX_SAFE_INTEGER

function tree(rows) {
  const roots = rows.filter(r => r.title?.trim().toLowerCase() === "nsh port" && !r.parent_id)
  if (roots.length !== 1) throw new Error("Expected one NSH Port root in the local catalog")
  const children = new Map()
  for (const r of rows) {
    const parent = r.parent_id ?? r.oc?.parentID
    if (!children.has(parent)) children.set(parent, [])
    children.get(parent).push(r.id)
  }
  const ids = new Set([roots[0].id])
  for (const id of ids) for (const child of children.get(id) ?? []) ids.add(child)
  return ids
}

function sessionInfo(r, mapPath, end, lastTime) {
  const time = { created: r.time_created, updated: r.time_updated < end ? r.time_updated : lastTime ?? r.time_created }
  for (const key of ["busy", "idle", "viewed", "archived"]) {
    const stamp = r[`time_${key}`]
    if (stamp != null && stamp < end) time[key] = stamp
  }
  const oc = r.oc ?? {}
  const future = r.time_updated >= end || r.time_idle >= end || r.time_busy >= end
  const safe = future
    ? { kind: oc.kind, parentID: oc.parentID, lead: oc.lead?.at < end ? { at: oc.lead.at } : undefined }
    : Object.fromEntries(["parentID", "kind", "work", "pinned", "lead", "report", "turn", "workTitle",
        "assist", "multirun", "leadPublished", "changes", "originalSessionID", "reviewSessionID", "linked_issues"]
        .filter(key => key in oc).map(key => [key, oc[key]]))
  if (future && oc.work?.openedAt < end) {
    const { openedAt, openedBy, doneAt } = oc.work
    safe.work = doneAt != null && doneAt < end
      ? { state: "done", openedAt, openedBy, doneAt }
      : { state: "open", openedAt, openedBy }
  }
  return {
    id: r.id, projectID: r.project_id, parentID: r.parent_id ?? undefined,
    fork: r.fork_session_id ? { sessionID: r.fork_session_id, boundary: parse(r.fork_boundary) } : undefined,
    location: { directory: mapPath(r.directory), workspaceID: r.workspace_id ?? undefined }, subpath: r.path || undefined,
    title: r.title ?? undefined, agent: r.agent ?? undefined, model: parse(r.model),
    time, metadata: { openchamber: safe }, outcome: time.idle ? r.idle_outcome ?? undefined : undefined,
    cost: future ? 0 : r.cost,
    tokens: future ? { input: 0, output: 0, reasoning: 0, cache: { read: 0, write: 0 } } : {
      input: r.tokens_input, output: r.tokens_output, reasoning: r.tokens_reasoning,
      cache: { read: r.tokens_cache_read, write: r.tokens_cache_write },
    },
  }
}

// A session row has only the last outcome and selections. An idle message
// records the earlier terminal; the next switch records the previous value.
function asOf(db, mapPath) {
  const idle = db.prepare(`SELECT time_created,json_extract(data,'$.outcome') AS outcome
    FROM session_message WHERE session_id=? AND type='idle' AND time_created<? ORDER BY seq DESC LIMIT 1`)
  const change = db.prepare(`SELECT data FROM session_message WHERE session_id=? AND type=?
    AND time_created>=? ORDER BY seq LIMIT 1`)
  return (row, end, lastTime) => {
    const info = sessionInfo(row, mapPath, end, lastTime)
    if (row.time_idle >= end) {
      const previous = idle.get(row.id, end)
      if (previous) {
        info.time.idle = previous.time_created
        info.outcome = previous.outcome
      }
    }
    for (const key of ["model", "agent"]) {
      const next = change.get(row.id, `${key}-switched`, end)
      if (next) info[key] = JSON.parse(next.data).previous
    }
    const moved = parse(change.get(row.id, "location-switched", end)?.data)?.previous
    if (moved) {
      const { location, projectID, subpath } = moved
      info.location = { ...location, directory: mapPath(location.directory) }
      info.projectID = projectID ?? info.projectID
      info.subpath = subpath
    }
    return info
  }
}

function catalog(db, cutoffMs, mapPath) {
  const projects = db.prepare(`SELECT id,worktree,vcs,name,sandboxes,time_created,time_updated,time_active,time_archived
    FROM project ORDER BY id`).all().map(r => ({
    id: r.id, canonical: mapPath(r.worktree), vcs: r.vcs ?? undefined, name: r.name ?? undefined,
    sandboxes: (parse(r.sandboxes) ?? []).map(mapPath),
    time: { created: r.time_created, updated: r.time_updated, active: r.time_active, archived: r.time_archived ?? undefined },
  }))
  const rows = db.prepare(`SELECT id,project_id,parent_id,fork_session_id,fork_boundary,title,directory,path,workspace_id,
    agent,model,cost,tokens_input,tokens_output,tokens_reasoning,tokens_cache_read,tokens_cache_write,
    time_created,time_updated,time_busy,time_idle,time_viewed,time_archived,idle_outcome,
    json_extract(metadata,'$.openchamber') AS meta FROM session_v2 ORDER BY id`).all()
  for (const r of rows) r.oc = parse(r.meta)
  const nshIds = tree(rows)
  const historical = asOf(db, mapPath)
  const index = new Map()
  const timelineSessions = []
  const count = db.prepare(`SELECT count(*) AS n FROM session_message INDEXED BY session_message_session_time_created_id_idx
    WHERE session_id=? AND time_created<?`)
  const last = db.prepare(`SELECT seq,time_created FROM session_message INDEXED BY session_message_session_time_created_id_idx
    WHERE session_id=? AND time_created<? ORDER BY time_created DESC,id DESC LIMIT 1`)
  const max = db.prepare(`SELECT seq FROM session_message WHERE session_id=? ORDER BY seq DESC LIMIT 1`)
  let messages = 0, otherMessages = 0, sourceMessages = 0
  const hash = createHash("sha256")
  for (const r of rows) {
    const nsh = nshIds.has(r.id)
    const end = nsh ? cutoffMs : high
    const total = count.get(r.id, high).n
    sourceMessages += total
    if (nsh) timelineSessions.push(historical(r, r.time_created, r.time_created))
    if (r.time_created >= end) continue
    const n = nsh ? count.get(r.id, end).n : total
    const info = nsh ? historical(r, end, last.get(r.id, end)?.time_created) : sessionInfo(r, mapPath, end)
    index.set(r.id, { info, end, last: max.get(r.id)?.seq ?? -1, n })
    messages += n
    if (!nsh) otherMessages += n
    hash.update(JSON.stringify([r.id, n, info.time, info.parentID, r.oc?.parentID]))
  }
  const sessions = Array.from(index.values(), row => row.info).sort((a, b) => b.time.updated - a.time.updated || b.id.localeCompare(a.id))
  const otherSessions = sessions.filter(s => !nshIds.has(s.id)).length
  const expected = {
    sourceSessions: rows.length, sourceMessages, catalogProjects: projects.length, sessions: sessions.length,
    messages, otherSessions, otherMessages, nshSessions: sessions.length - otherSessions, nshMessages: messages - otherMessages,
    sourceNshSessions: nshIds.size, nested: sessions.filter(s => s.parentID || s.metadata.openchamber.parentID).length,
    archived: sessions.filter(s => s.time.archived).length,
    roots: sessions.filter(s => !s.parentID && !s.metadata.openchamber.parentID).length,
    indexHash: hash.digest("hex"),
  }
  const target = info => {
    if (!info) throw new Error("Missing representative session")
    return { sessionId: info.id, directory: info.location.directory, projectId: info.projectID, messages: index.get(info.id).n }
  }
  const pick = predicate => sessions.filter(s => !s.time.archived && predicate(s))
    .sort((a, b) => index.get(b.id).n - index.get(a.id).n)[0]
  const root = index.get(nshIds.values().next().value)?.info
  const targets = {
    lead: target(root), nsh: target(pick(s => nshIds.has(s.id) && s !== root)),
    other: target(pick(s => !nshIds.has(s.id) && !s.parentID && !s.metadata.openchamber.parentID)),
  }
  return {
    sessions, projects, timelineSessions, nshIds, targets, expected, cutoffMs,
    session: id => index.get(id)?.info,
    ...history(db, index, nshIds, cutoffMs, mapPath),
  }
}

export function openDataset({ cutoffMs, root = "/nsh-replay", profile = join(root, "data") }) {
  if (!Number.isSafeInteger(cutoffMs)) throw new Error("Missing NSH replay boundary")
  const directory = join(root, "home", "projects")
  const chats = join(homedir(), ".config/openchamber/chats")
  const mapPath = original => {
    if (original === chats) return join(profile, "chats")
    if (original.startsWith(`${chats}/`)) return join(profile, "chats", digest(original).slice(0, 24))
    // Retain ancestry for directory grouping without reproducing local names.
    const segments = original.split("/").filter(Boolean).map(segment => digest(segment).slice(0, 12))
    return join(directory, ...segments)
  }
  const db = new DatabaseSync(join(homedir(), ".local/share/opencode/opencode.db"), { readOnly: true })
  try {
    // Hold the reader only through index construction. A long-lived snapshot
    // here prevents the working app from checkpointing its WAL.
    db.exec("PRAGMA query_only=ON; PRAGMA temp_store=MEMORY; BEGIN")
    const dataset = catalog(db, cutoffMs, mapPath)
    db.exec("COMMIT")
    const version = db.prepare("PRAGMA data_version")
    const initial = version.get().data_version
    const audit = () => ({ ...dataset.expected, sourceChanged: initial !== version.get().data_version })
    return { ...dataset, mapPath, audit, close: () => db.close() }
  } catch (error) {
    db.close()
    throw error
  }
}

export async function prepareData({ root, profile, cutoffMs }) {
  for (const path of [root, profile]) {
    const stat = statSync(path)
    if (realpathSync(path) !== path || !path.startsWith(`${realpathSync("/tmp/opencode")}/`) || (stat.mode & 0o077) || stat.uid !== process.getuid()) {
      throw new Error("NSH requires a private temporary root")
    }
  }
  const { bavail, bsize } = statfsSync(root)
  if (bavail * bsize < 2 ** 30) throw new Error("Insufficient free space for the isolated profile")
  const env = { HOME: join(root, "home"), OPENCHAMBER_DATA_DIR: profile }
  mkdirSync(env.HOME, { mode: 0o700 })
  const dataset = openDataset({ cutoffMs, root, profile })
  try {
    const { preferences, seedSettings } = await import("./preferences.mjs")
    const { settings, storage, machines, counts, folders } = preferences(dataset)
    Object.assign(dataset, { settings, storage, machines })
    Object.assign(dataset.expected, counts)
    mkdirSync(join(env.HOME, "projects"), { mode: 0o700 })
    for (const dir of new Set([...settings.projects.map(p => p.path), ...dataset.sessions.map(s => s.location.directory)])) {
      mkdirSync(dir, { mode: 0o700, recursive: true })
    }
    for (const [name, document] of Object.entries(seedSettings(settings))) {
      writeFileSync(join(profile, name), JSON.stringify(document), { mode: 0o600, flag: "wx" })
    }
    writeFileSync(join(env.OPENCHAMBER_DATA_DIR, "sessions-directories.json"), JSON.stringify(folders), { mode: 0o600, flag: "wx" })
    return { env, expected: dataset.expected, targets: dataset.targets, dataset, storage }
  } catch (error) {
    dataset.close()
    throw error
  }
}
