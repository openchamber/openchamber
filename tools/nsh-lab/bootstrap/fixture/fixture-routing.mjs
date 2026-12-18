import { writeFileSync } from "node:fs"
import { join } from "node:path"

export const FIXTURE_CLASSIFIER_PATH = "/__parity/classifier"
const MODEL = { providerID: "perf", modelID: "parity-live" }

export const ROUTING_FIXTURE_SESSION = {
  key: "parity-routing-plan",
  title: "Parity routing after Plan",
  model: `${MODEL.providerID}/${MODEL.modelID}`,
  ageMinutes: 160,
  spanMinutes: 1,
  turns: [{ prompt: "fixture:text Sketch a retry test.", agent: "plan" }],
}

export const writeFixtureRouting = (dataDir, fixturePort) => {
  const write = (name, value) => writeFileSync(join(dataDir, name), JSON.stringify({ version: 1, ...value }), { mode: 0o600 })
  write("classification.json", { source: "custom" })
  write("classifier-endpoint.json", {
    endpoint: { url: `http://127.0.0.1:${fixturePort}${FIXTURE_CLASSIFIER_PATH}`, model: "parity-classifier" },
  })
  write("routing.json", {
    enabled: true,
    fallback: { model: MODEL },
    safetyNet: { enabled: true, threshold: 0.6 },
    categories: {
      implement: { builtin: true, model: MODEL, agent: "build" },
      research: { builtin: true, model: MODEL, agent: "plan" },
    },
  })
}

export const fixtureClassifierResponse = (questions) => {
  const choices = { probe: "blue", category: "implement", kind: "remote_change" }
  return {
    answers: Object.fromEntries(Object.entries(questions ?? {}).flatMap(([name, question]) => {
      if (question?.type === "noul") return [[name, { noul: 0 }]]
      const choice = Object.hasOwn(choices, name) ? choices[name] : undefined
      // Safety Net always holds for a human. Unrecognised choices have no verdict.
      return question?.type === "choice" && choice && Object.hasOwn(question.criteria ?? {}, choice)
        ? [[name, { choice, confidence: 1 }]]
        : []
    })),
  }
}
