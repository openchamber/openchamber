import assert from "node:assert/strict"
import test from "node:test"
import { planScriptedResponse } from "../perf/fixture-conversations.mjs"

test("the permission fixture confirms only a rejection with the exact model-facing note", () => {
  const user = { role: "user", content: "Check permission feedback on a guarded read." }
  const read = planScriptedResponse([user]).toolCalls[0]
  assert.equal(read.name, "read")
  assert.equal(read.arguments.path, "notes.secret")

  const answer = (content) => planScriptedResponse([
    user, { role: "tool", tool_call_id: read.id, content },
  ]).text
  const note = "Use the public notes instead"
  const rejection = (message) => JSON.stringify({ error: { type: "permission.rejected", message }, content: [] })
  const confirmed = "Guarded read result: rejected with the exact note.\n"

  assert.equal(answer(rejection(note)), confirmed)
  assert.notEqual(answer(rejection(`${note}.`)), confirmed)
  assert.notEqual(answer(`<content>${note}</content>`), confirmed)
  assert.notEqual(answer(JSON.stringify({ error: { type: "aborted", message: note } })), confirmed)
})
