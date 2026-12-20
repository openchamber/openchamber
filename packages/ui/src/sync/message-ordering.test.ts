import { describe, expect, test } from "bun:test"
import type { Message } from "@/lib/opencode/model"
import {
  insertMessageInEventOrder,
  messagesBefore,
  messagesFrom,
} from "./message-ordering"
import { createOptimisticItem } from "./optimistic"

const message = (id: string, created: number): Message => ({
  id,
  sessionID: "session-a",
  role: "user",
  time: { created },
})

const context = (id: string, created: number): Message => ({
  id,
  sessionID: "session-a",
  role: "synthetic",
  time: { created },
  text: "ctx",
})

describe("message chronology", () => {
  test("appends post-rollover IDs in event order", () => {
    const legacy = message("msg_ffffffffffffLegacy", 100)
    const current = message("msg_000000000000Current", 200)

    const messages = [legacy]
    insertMessageInEventOrder(messages, current)
    expect(messages).toEqual([legacy, current])
  })

  test("keeps arrival order despite clock skew or equal timestamps", () => {
    const second = message("msg_b", 100)
    const first = message("msg_a", 100)
    const skewed = message("msg_future", 50_000)
    const messages = [skewed, second]
    insertMessageInEventOrder(messages, first)
    expect(messages).toEqual([skewed, second, first])
  })

  test("puts context that shares the prompt's millisecond before the prompt", () => {
    // Real records: the prompt id is minted on the client before the server
    // admits its context, so every context id sorts after the prompt's.
    const prompt = message("msg_0e9dc5bf3001QxTq3rvK2OQgcE", 52)
    const earlierContext = context("msg_0e9dc5c52001runEUuNdAOJEFu", 51)
    const sameMsContext = context("msg_0e9dc5c570010BvEsKh7unRZV5", 52)

    const messages = [earlierContext, prompt]
    insertMessageInEventOrder(messages, sameMsContext)
    expect(messages).toEqual([earlierContext, sameMsContext, prompt])
  })

  test("a reply's next step goes above reports still waiting in the inbox, and a delivery keeps their order", () => {
    const first = context("msg_report_1", 100)
    const waiting = (id: string): Message => ({ id, sessionID: "session-a", role: "synthetic", time: { created: 101 }, text: "ctx", pending: true })
    const second = waiting("msg_report_2")
    const third = waiting("msg_report_3")
    const step: Message = { id: "msg_step", sessionID: "session-a", role: "assistant", time: { created: 105 }, agent: "build", providerID: "p", modelID: "m" }
    const messages = [first, second, third]
    insertMessageInEventOrder(messages, step)
    expect(messages).toEqual([first, step, second, third])

    const delivered = context("msg_report_2", 110)
    messages.splice(messages.indexOf(second), 1)
    insertMessageInEventOrder(messages, delivered)
    expect(messages).toEqual([first, step, delivered, third])
  })

  test("a prompt just sent goes under a report waiting in the inbox and stays there through both deliveries", () => {
    const answer: Message = { id: "msg_answer", sessionID: "session-a", role: "assistant", time: { created: 90 }, agent: "build", providerID: "p", modelID: "m" }
    const report: Message = { id: "msg_report", sessionID: "session-a", role: "synthetic", time: { created: 100 }, text: "ctx", pending: true }
    const prompt = message("msg_prompt", 120)
    createOptimisticItem(prompt, [])
    const messages: Message[] = [answer, report]
    insertMessageInEventOrder(messages, prompt)
    expect(messages).toEqual([answer, report, prompt])

    const deliveredReport = context("msg_report", 130)
    messages.splice(messages.indexOf(report), 1)
    insertMessageInEventOrder(messages, deliveredReport)
    expect(messages).toEqual([answer, deliveredReport, prompt])

    const deliveredPrompt = message("msg_prompt", 131)
    messages.splice(messages.indexOf(prompt), 1)
    insertMessageInEventOrder(messages, deliveredPrompt)
    expect(messages).toEqual([answer, deliveredReport, deliveredPrompt])
  })

  test("splits a revert branch by marker position instead of ID value", () => {
    const before = message("msg_ffffBefore", 100)
    const marker = message("msg_0000Marker", 200)
    const after = message("msg_0001After", 300)
    const messages = [before, marker, after]

    expect(messagesBefore(messages, marker.id)).toEqual([before])
    expect(messagesFrom(messages, marker.id)).toEqual([marker, after])
  })

  test("does not destructively split when the marker is not materialized", () => {
    const messages = [message("msg_a", 100)]
    expect(messagesBefore(messages, "missing")).toBe(messages)
    expect(messagesFrom(messages, "missing")).toEqual([])
  })
})
