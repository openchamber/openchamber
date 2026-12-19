import { describe, expect, test } from "bun:test";
import { codemodeNoticeSummary, sessionNoticeLine } from "@/components/chat/message/sessionNoticePresentation";

const t = (key, params) => `${key}${params ? JSON.stringify(params) : ""}`;
const line = (notice) => sessionNoticeLine({ text: "Body", ...notice }, t, undefined);
const pull = (fields) => line({ kind: "pull-request", url: "https://github.com/a/b/pull/3", number: 3, events: ["merged"], failedChecks: [], authors: [], ...fields });
const job = (fields) => ({ kind: "codemode", jobID: "j", state: "completed", output: "", text: "", ...fields });

describe("sessionNoticeLine", () => {
  for (const event of ["merged", "closed", "checks-failed", "checks-passed", "conflict", "behind", "activity", "queue-removed", "unreadable"]) test(event, () => expect(pull({ events: [event] })));
  test("named checks, authors and a reason", () => expect(pull({ events: ["checks-failed", "activity", "queue-removed"], failedChecks: ["lint", "test"], authors: ["ann"], queueRemovalReason: "conflict" })));
  test("timer", () => expect(line({ kind: "extension-wait", subject: "S", outcome: "fired", summary: "Sum", timerMinutes: 5 })));
  test("script wait", () => expect(line({ kind: "extension-wait", subject: "S", outcome: "ended", summary: "Sum", scriptMinutes: 5 })));
  test("wait", () => expect(line({ kind: "extension-wait", subject: "S", outcome: "fired", summary: "Sum" })));
  for (const outcome of ["answered", "declined", "ui-not-drawn"]) {
    test(`page ${outcome}`, () => expect(line({ kind: "page-answer", title: "P", outcome, summary: "Yes", details: "" })));
    test(`page ${outcome} with details`, () => expect(line({ kind: "page-answer", title: "P", outcome, summary: "Yes", details: "- x" })));
  }
  test("lead handover", () => expect(line({ kind: "lead-handover", title: "L" })));
  test("one lead answer", () => expect(line({ kind: "lead-answer", answers: [{ question: "Q", answer: "A", note: "N" }], suggestions: [] })));
  test("several lead answers", () => expect(line({ kind: "lead-answer", answers: [{ question: "Q", answer: "A" }, { question: "R", note: "N" }], suggestions: [{ item: "I", accepted: true }, { item: "J", accepted: false }] })));
  test("plugin", () => expect(line({ kind: "plugin", label: "Plugin" })));
  test("restart", () => expect(line({ kind: "restart" })));
  test("failed command", () => expect(line({ kind: "command-failed", command: "npm test" })));
  for (const folder of ["/a/b/", "C:\\a\\b", "/", null]) test(`moved ${folder}`, () => expect(line({ kind: "moved", folder })));
});

describe("codemode", () => {
  const cases = {
    plain: {}, output: { output: "done" }, failed: { state: "error" }, stopped: { state: "cancelled" }, exit: { exitCode: 2 }, signal: { signal: "SIGKILL" },
    shell: { shell: { output: "a ``` b", killed: "memory", fullOutputPath: "/tmp/o", tail: "end" }, signal: "SIGKILL" }, empty: { shell: { output: "" } },
  };
  for (const [name, fields] of Object.entries(cases)) {
    test(name, () => expect(line(job(fields))));
    test(`${name} summary`, () => expect(codemodeNoticeSummary(job(fields), t)));
  }
});
