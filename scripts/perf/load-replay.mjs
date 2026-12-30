/**
 * Replays a recorded event stream of working agents (see `dist-proxy.mjs`).
 *
 * The directory holds what `load-capture.mjs` wrote: `frames.tsv`, one
 * `<milliseconds>\t<frame>` per line, and the status reads taken beside it.
 */

import { createRequire } from "node:module"
import { readFileSync } from "node:fs"
import { join } from "node:path"

const { WebSocket, WebSocketServer } = createRequire(new URL("../../packages/web/package.json", import.meta.url))("ws")

const TIME = /\b1[789]\d{11}\b/g
const ID = /\b(msg|evt|inb|shl|job)_[A-Za-z0-9]+/g
const SEQ = /"seq":(\d+)/g

/**
 * The frames worth replaying: a message whose start lies before the recording
 * would arrive as text of a message nobody has, which the app answers with a
 * read of the transcript.
 */
export const readFrames = (text) => {
  const started = new Set()
  const frames = []
  for (const line of text.split("\n")) {
    const tab = line.indexOf("\t")
    if (tab < 0) continue
    const data = line.slice(tab + 1)
    const { type, payload } = JSON.parse(data)
    if (type !== "event" || payload.type === "openchamber:heartbeat") continue
    const messageID = payload.data?.assistantMessageID
    if (payload.type === "session.step.started") started.add(messageID)
    if (messageID && !started.has(messageID)) continue
    frames.push({ at: Number(line.slice(0, tab)), data })
  }
  return frames
}

/** One frame as pass `pass` delivers it, with its times moved to the pass. */
export const rewriteFrame = (data, { pass, recordedFrom, playedFrom, speed }) => data
  .replace(TIME, (value) => String(Math.round(playedFrom + (Number(value) - recordedFrom) / speed)))
  .replace(ID, (value) => `${value}r${pass}`)
  .replace(SEQ, (_, value) => `"seq":${Number(value) + pass * 1_000_000}`)

/**
 * Status frames that start a turn in the given idle sessions, one after
 * another, and end each when the next one starts: `[{ at, data }]`.
 */
export const turnFrames = (frames, sessionIds, seconds, until) => {
  const sample = frames.find(({ data }) => data.includes('"openchamber:session-status"') && data.includes('"status":"busy"'))?.data
  if (!sample || sessionIds.length === 0 || !(seconds > 0)) return []
  const recorded = JSON.parse(sample).payload.properties.sessionID
  const turns = []
  for (let index = 0, at = seconds * 1000; at < until; index += 1, at += seconds * 1000) {
    const frame = (id) => sample.replaceAll(recorded, id)
    if (index > 0) turns.push({ at, data: frame(sessionIds[(index - 1) % sessionIds.length]).replace('"status":"busy"', '"status":"idle"') })
    turns.push({ at, data: frame(sessionIds[index % sessionIds.length]) })
  }
  return turns
}

export const createReplay = (directory, speed) => {
  const frames = readFrames(readFileSync(join(directory, "frames.tsv"), "utf8"))
  if (frames.length === 0) throw new Error(`${directory} holds no frames to replay`)
  const recordedFrom = Number(readFileSync(join(directory, "started-at"), "utf8"))
  const length = frames.at(-1).at / speed + 1000
  const clients = new Set()
  const server = new WebSocketServer({ noServer: true })
  // Later than any pass an earlier proxy played to the same stand.
  let pass = Math.floor(Date.now() / 1000) % 100_000
  let playedFrom = Date.now()
  let cursor = 0
  let turns = []
  const working = new Set()
  const broadcast = (frame) => {
    if (clients.size === 0) return
    const data = rewriteFrame(frame, { pass, recordedFrom, playedFrom, speed })
    for (const client of clients) if (client.readyState === WebSocket.OPEN) client.send(data)
  }

  const restart = (turnSessions = [], turnSeconds = 0) => {
    pass += 1
    playedFrom = Date.now()
    cursor = 0
    turns = turnFrames(frames, turnSessions, turnSeconds, length)
    working.clear()
  }
  setInterval(() => {
    const elapsed = Date.now() - playedFrom
    while (cursor < frames.length && frames[cursor].at / speed <= elapsed) {
      broadcast(frames[cursor].data)
      cursor += 1
    }
    while (turns.length > 0 && turns[0].at <= elapsed) {
      const { data } = turns.shift()
      const { sessionID, status } = JSON.parse(data).payload.properties
      if (status === "busy") working.add(sessionID)
      else working.delete(sessionID)
      broadcast(data)
    }
    if (elapsed > length) restart()
  }, 5)

  const reads = {
    "/api/sessions/status": "sessions-status.json",
    "/api/session-activity": "session-activity.json",
    "/api/session/active": "session-active.json",
  }
  const snapshot = (pathname) => {
    if (!reads[pathname]) return null
    const body = JSON.parse(readFileSync(join(directory, reads[pathname]), "utf8").replace(TIME, String(Date.now() - 60_000)))
    // A read that calls a started turn idle makes the app read every session again.
    if (pathname === "/api/session/active") for (const id of working) body.data[id] = { type: "running" }
    return JSON.stringify(body)
  }
  return {
    restart,
    snapshot,
    accept: (request, socket, head, upstreamUrl) => server.handleUpgrade(request, socket, head, (client) => {
      const upstream = new WebSocket(upstreamUrl.href.replace(/^http/, "ws"), { origin: upstreamUrl.origin })
      upstream.on("message", (data) => {
        const text = data.toString()
        // The idle stand's own word on the recorded sessions would stop them.
        if (/"openchamber:session-(status|activity)"/.test(text)) return
        client.send(text)
        if (text.startsWith('{"type":"ready"')) clients.add(client)
      })
      client.on("message", (data) => { if (upstream.readyState === WebSocket.OPEN) upstream.send(data.toString()) })
      const end = () => { clients.delete(client); client.close(); upstream.close() }
      for (const side of [client, upstream]) { side.on("close", end); side.on("error", end) }
    }),
  }
}
