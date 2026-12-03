import { describe, expect, test } from "bun:test"
import React from "react"
import { renderToStaticMarkup } from "react-dom/server"
import { resolveSessionPlaceholder } from "./sessionPlaceholder"

type PlaceholderInput = Parameters<typeof resolveSessionPlaceholder>[0]

const t: PlaceholderInput["t"] = (key) => key

const base: PlaceholderInput = {
  t,
  draftOpen: false,
  draftPresentationExiting: false,
  useCompactDraftLayout: false,
  isDesktopExpandedInput: false,
  isSessionHydrating: true,
  messageCount: 0,
  showsCachedRows: false,
  sessionIsWorking: false,
  spaceStopped: false,
  effectiveSessionDirectory: "/repo",
  loadStatus: "loading",
  authSessionExpired: false,
  retrySessionLoad: () => undefined,
}

const markup = (input: PlaceholderInput) => renderToStaticMarkup(<>{resolveSessionPlaceholder(input)}</>)

describe("resolveSessionPlaceholder", () => {
  test("a hydrating session with no messages shows the skeleton while it is idle", () => {
    expect(markup(base)).toContain("data-chat-hydration-skeleton")
  })

  test("a busy session with no messages shows the skeleton instead of an empty body", () => {
    expect(markup({ ...base, sessionIsWorking: true })).toContain("data-chat-hydration-skeleton")
  })

  test("a failed history read stays visible and retryable while the session is busy", () => {
    const html = markup({ ...base, sessionIsWorking: true, loadStatus: "error" })
    expect(html).toContain("chat.container.sessionLoadError.title")
    expect(html).toContain("chat.container.sessionLoadError.retry")
  })

  test("a failed history read never covers a busy session's live rows", () => {
    expect(resolveSessionPlaceholder({ ...base, sessionIsWorking: true, messageCount: 2, loadStatus: "error" })).toBeUndefined()
  })

  test("a busy session that already shows messages keeps rendering its transcript", () => {
    expect(resolveSessionPlaceholder({ ...base, sessionIsWorking: true, messageCount: 4 })).toBeUndefined()
  })

  test("a loaded session with no messages renders no loading or error surface", () => {
    const html = markup({ ...base, isSessionHydrating: false })
    expect(html).not.toContain("data-chat-hydration-skeleton")
    expect(html).not.toContain("chat.container.sessionLoadError.title")
  })
})
