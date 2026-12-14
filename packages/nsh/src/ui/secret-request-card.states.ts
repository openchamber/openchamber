import type { ToolPart } from "@/lib/opencode/model";
import type { RequestedSecret, RequestedSecretRun } from "@/lib/opencode/tools";
import type { SecretRunFields } from "@/lib/secretRequestAnswer";

type Options = {
  kind?: "request" | "run" | "forget";
  offline?: boolean;
  remote?: boolean;
  settled?: boolean;
  fields?: "missing" | "empty" | "saved" | "all";
  answer?: "fail" | "pending";
  width?: number;
  rtl?: boolean;
};

const state = (name: string, options: Options = {}) => ({
  id: `secret-request-card-${name}`, options, width: options.width ?? 560, direction: options.rtl ? "rtl" as const : "ltr" as const,
});

export const secretCardStates = [
  state("request"),
  state("request-offline", { offline: true }),
  state("request-remote", { remote: true }),
  state("request-pending", { answer: "pending" }),
  state("request-failure", { answer: "fail" }),
  state("run", { kind: "run" }),
  state("run-saved", { kind: "run", fields: "saved" }),
  state("run-all-options", { kind: "run", fields: "all" }),
  state("run-loading", { kind: "run", fields: "missing" }),
  state("run-empty", { kind: "run", fields: "empty" }),
  state("run-remote", { kind: "run", remote: true }),
  state("run-settled", { kind: "run", settled: true }),
  state("run-offline", { kind: "run", offline: true }),
  state("run-send-failure", { kind: "run", answer: "fail" }),
  state("forget", { kind: "forget", fields: "all" }),
  state("forget-offline", { kind: "forget", fields: "all", offline: true }),
  state("forget-loading", { kind: "forget", fields: "missing" }),
  state("forget-empty", { kind: "forget", fields: "empty" }),
  state("forget-remote", { kind: "forget", remote: true }),
  state("forget-settled", { kind: "forget", settled: true }),
  state("forget-failure", { kind: "forget", fields: "all", answer: "fail" }),
  state("narrow", { width: 300 }),
  state("rtl", { kind: "run", rtl: true, width: 360, fields: "all" }),
];

export const fixturePart: ToolPart = {
  id: "prt_fixture", sessionID: "ses_fixture", messageID: "msg_fixture", callID: "call_fixture",
  type: "tool", tool: "openchamber_secret", state: { status: "pending", input: {}, raw: "" },
};

export const fixtureRequest: RequestedSecret = {
  label: "Build access", reason: "Потрібен ключ для перевірки результатів у тестовому середовищі.", placeholder: undefined,
};

export const fixtureRun: RequestedSecretRun = {
  program: "example-check", command: "example-check validate --report documentation", reason: fixtureRequest.reason,
  fields: [
    { env: "BUILD_ACCESS", label: "Build access", placeholder: "Test credential" },
    { env: "REPORT_ACCESS", label: "Report access", placeholder: undefined },
    { env: "CACHE_ACCESS", label: "Cache access", placeholder: undefined },
  ],
};

export function fixtureFields(options: Options): SecretRunFields | null {
  if (options.fields === "missing") return null;
  const saved = options.fields === "all" && options.kind === "forget" ? ["BUILD_ACCESS", "REPORT_ACCESS", "CACHE_ACCESS"]
    : options.fields === "all" ? ["REPORT_ACCESS", "CACHE_ACCESS"] : options.fields === "saved" ? ["REPORT_ACCESS"] : [];
  return {
    fields: options.fields === "empty" ? [] : ["BUILD_ACCESS", "REPORT_ACCESS"],
    saved, reused: options.fields === "all" ? ["CACHE_ACCESS"] : [],
    savedGlobally: options.fields === "all" ? ["BUILD_ACCESS", "CACHE_ACCESS"] : [],
    savedInBoth: options.fields === "all" ? ["CACHE_ACCESS"] : [],
    canSave: options.fields === "all" || options.fields === "saved", canSaveGlobally: options.fields === "all",
  };
}

export const fixtureDirectory = (options: Options) => options.remote ? "/nodes/123456789abc/project" : "/fixture/project";
export const syntheticInput = "fixture-input";
