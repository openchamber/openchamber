import assert from "node:assert/strict"
import { test } from "node:test"
import { readFrames, rewriteFrame, turnFrames } from "./load-replay.mjs"

const frame = (at, type, data = {}) => `${at}\t${JSON.stringify({ type: "event", payload: { type, data } })}`

test("leaves out frames of a message that started before the recording", () => {
  const frames = readFrames([
    `0\t${JSON.stringify({ type: "ready" })}`,
    frame(10, "session.text.delta", { assistantMessageID: "msg_old" }),
    frame(20, "session.step.started", { assistantMessageID: "msg_new" }),
    frame(30, "session.text.delta", { assistantMessageID: "msg_new" }),
    frame(40, "openchamber:heartbeat"),
    frame(50, "session.patched"),
    "",
  ].join("\n"))
  assert.deepEqual(frames.map(({ at }) => at), [20, 30, 50])
})

test("a pass brings new message ids, later numbers and times that shrink with the speed", () => {
  const data = JSON.stringify({ id: "msg_a1", sessionID: "ses_a1", seq: 7, created: 1798164006000 })
  const moved = JSON.parse(rewriteFrame(data, { pass: 2, recordedFrom: 1798164000000, playedFrom: 1798170000000, speed: 3 }))
  assert.deepEqual(moved, { id: "msg_a1r2", sessionID: "ses_a1", seq: 2_000_007, created: 1798170002000 })
})

test("a turn in one idle session ends when the next one starts", () => {
  const status = JSON.stringify({ type: "event", payload: { type: "openchamber:session-status", properties: { sessionID: "ses_rec", status: "busy" } } })
  const turns = turnFrames([{ at: 0, data: status }], ["ses_a", "ses_b"], 2, 5000)
  assert.deepEqual(turns.map(({ at, data }) => [at, JSON.parse(data).payload.properties.sessionID, JSON.parse(data).payload.properties.status]), [
    [2000, "ses_a", "busy"], [4000, "ses_a", "idle"], [4000, "ses_b", "busy"],
  ])
})
