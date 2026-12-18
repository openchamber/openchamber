import { writeFileSync } from "node:fs"
import { join } from "node:path"

const states = [
  { key: "clean", status: "clean" },
  {
    key: "disputed", status: "disputed",
    dispute: "The reviewer wants randomized backoff for simultaneous clients.\nThe implementer prefers fixed delays because this retry is local.",
  },
  { key: "failed", status: "failed", error: "The fixture reviewer could not finish." },
  { key: "interrupted", status: "stopped" },
  { key: "limit", status: "limit", round: 5 },
  { key: "waiting-for-reviewer", status: "running", step: "review" },
  { key: "waiting-for-implementer", status: "running", step: "implement" },
]

export const REVIEW_OFFER_KEY = "parity-review-offer"
const REVIEWER_KEY = "parity-reviewer"
const reviewKey = (key) => `parity-review-${key}`
const session = (key, title, ageMinutes, turns = []) => ({ key, title, ageMinutes, spanMinutes: 1, turns })

export const REVIEW_OFFER_TURN = {
  id: "parity_review_offer",
  prompt: "Summarize the retry changes ready for review.",
  answer: "The working tree narrows the retry limit and adds a cancellation regression test.\n",
}

export const REVIEW_FIXTURE_SESSIONS = [
  session(REVIEW_OFFER_KEY, "Parity review offer", 125, [REVIEW_OFFER_TURN]),
  ...states.map(({ key }, index) => session(reviewKey(key), `Parity review ${key.replaceAll("-", " ")}`, 126 + index)),
  session(REVIEWER_KEY, "Parity reviewer transcript", 140),
]

export const writeReviewRuns = (dataDir, directory, ids, now) => {
  const reviewSessionID = ids[REVIEWER_KEY]
  const runs = states.map(({ key, status, step = "review", round = 1, error, dispute }) => {
    const originalSessionID = ids[reviewKey(key)]
    if (!originalSessionID || !reviewSessionID) throw new Error(`Missing review fixture session for ${key}`)
    return {
      originalSessionID,
      reviewSessionID,
      directory,
      status,
      step,
      round,
      prompts: { reviewStart: "", reviewRules: "", feedbackToImplementer: "", responseToReviewer: "" },
      send: null,
      // Empty transcripts have no idle result, so the runtime keeps waiting
      // until the browser stops the run. Boot never starts a model on its own.
      awaiting: status === "running"
        ? { sessionID: step === "review" ? reviewSessionID : originalSessionID, afterIdleID: null }
        : null,
      startedAt: now - 120_000,
      updatedAt: now - 60_000,
      error,
      dispute,
    }
  })
  writeFileSync(join(dataDir, "auto-review.json"), JSON.stringify({ revision: 1, runs }), { mode: 0o600 })
}
