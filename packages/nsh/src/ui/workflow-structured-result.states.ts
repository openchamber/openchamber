import type { JsonNode } from "@/lib/workflows/model";
import { readResult, type ResultNode } from "@/lib/workflows/resultModel";

export type WorkflowStructuredResultFixtureState = {
  id: string;
  width: number;
  direction: "ltr" | "rtl";
  narrow: boolean;
  node: ResultNode;
};

const str = (text: string): JsonNode => ({ kind: "scalar", text, tone: "string" });
const num = (value: number): JsonNode => ({ kind: "scalar", text: String(value), tone: "number" });
const bool = (value: boolean): JsonNode => ({ kind: "scalar", text: String(value), tone: "boolean" });
const list = (...items: JsonNode[]): JsonNode => ({ kind: "list", items });
const rec = (entries: Record<string, JsonNode>): JsonNode => ({ kind: "record", entries: Object.entries(entries) });

const LONG_TEXT = `${"The audit walked every route in the server and checked that each one validates its input, ".repeat(8)}and found two that did not.`;

const report = rec({
  summary: str("Audit of 42 routes finished."),
  routes: num(42),
  passed: bool(true),
  findings: list(
    rec({ route: str("/api/fs/raw"), status: str("failed"), severity: str("high"), lines: num(12), detail: rec({ reason: str("Path is not normalized before the root check."), fix: str("Normalize first.") }) }),
    rec({ route: str("/api/config/snippets"), status: str("passed"), severity: str("low"), lines: num(3) }),
    rec({ route: str("/api/openchamber/nodes"), status: str("needs review"), severity: str("medium"), lines: num(7) }),
  ),
  notes: list(str("Two routes skipped: dev-only."), str("Rate limits not covered.")),
  details: rec({
    server: rec({ node: str("22.11"), bun: str("1.2.4") }),
    client: rec({ browser: str("Chrome 141"), os: str("macOS 15") }),
  }),
});

export const workflowStructuredResultStates: readonly WorkflowStructuredResultFixtureState[] = [
  { id: "workflow-structured-result-record", width: 640, direction: "ltr", narrow: false, node: readResult(report) },
  { id: "workflow-structured-result-cards", width: 360, direction: "ltr", narrow: true, node: readResult(report) },
  { id: "workflow-structured-result-text", width: 640, direction: "ltr", narrow: false, node: readResult(str(LONG_TEXT)) },
  { id: "workflow-structured-result-empty", width: 640, direction: "ltr", narrow: false, node: readResult(list()) },
  { id: "workflow-structured-result-scalar", width: 640, direction: "ltr", narrow: false, node: readResult(num(17)) },
  { id: "workflow-structured-result-list", width: 640, direction: "ltr", narrow: false, node: readResult(list(rec({ a: num(1) }), str("mixed"), num(2))) },
  { id: "workflow-structured-result-rtl", width: 640, direction: "rtl", narrow: false, node: readResult(report) },
];
