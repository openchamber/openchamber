import type { CustomEndpointInput } from "@/lib/routing/routingApi";

import type { ClassifierTestState } from "./classifier-test-button";

type TestOutcome = Exclude<ClassifierTestState, { kind: "idle" }>;

export type ClassifierTestButtonState = {
  id: string;
  outcome: TestOutcome;
  started?: boolean;
  disabled?: boolean;
  draft?: CustomEndpointInput | null;
  savedCustom?: boolean;
  direction?: "rtl";
  width?: number;
};

export const classifierTestButtonLocale = "fr";
export const classifierTestButtonWidth = 540;
export const classifierTestButtonGap = 12;

const success = { kind: "done", result: { ok: true, source: "custom", model: "openai/gpt-5-mini", ms: 42 } } satisfies TestOutcome;
const running = { kind: "running" } satisfies TestOutcome;
const unavailable = { kind: "done", result: { ok: false, reason: "unavailable" } } satisfies TestOutcome;
const failed = { kind: "failed", error: "Service temporairement indisponible" } satisfies TestOutcome;

export const classifierTestButtonColumns: readonly (readonly ClassifierTestButtonState[])[] = [
  [
    { id: "classifier-test-button-base", outcome: success },
    { id: "classifier-test-button-disabled", outcome: success, disabled: true, draft: null },
    { id: "classifier-test-button-pending", outcome: running },
    { id: "classifier-test-button-narrow", outcome: unavailable, width: 144 },
    { id: "classifier-test-button-null-draft", outcome: success, draft: null },
    {
      id: "classifier-test-button-decisions",
      outcome: success,
      draft: { url: "https://gateway.example.com/v1/decisions", model: "openai/gpt-5-mini", format: "decisions" },
    },
    {
      id: "classifier-test-button-system-one",
      outcome: success,
      draft: { url: "https://jev.example.com/v1/systemone", model: "openai/gpt-5-mini" },
    },
    { id: "classifier-test-button-saved-custom", outcome: success, savedCustom: true },
    { id: "classifier-test-button-running", outcome: running, started: true },
    { id: "classifier-test-button-success", outcome: success, started: true },
    { id: "classifier-test-button-press-failure", outcome: failed },
  ],
  [
    { id: "classifier-test-button-unavailable", outcome: unavailable, started: true },
    { id: "classifier-test-button-timeout", outcome: { kind: "done", result: { ok: false, reason: "timeout", source: "gemini" } }, started: true },
    { id: "classifier-test-button-unparsable", outcome: { kind: "done", result: { ok: false, reason: "unparsable", source: "custom" } }, started: true },
    {
      id: "classifier-test-button-rtl",
      outcome: {
        kind: "done",
        result: {
          ok: false,
          reason: "network",
          source: "custom",
          message: "تعذر الاتصال بالخادم. لم تصل أي استجابة بعد إعادة المحاولة. تحقق من اتصال الشبكة ومن عنوان الخادم ثم حاول مرة أخرى.",
        },
      },
      started: true,
      direction: "rtl",
    },
    { id: "classifier-test-button-network-no-message", outcome: { kind: "done", result: { ok: false, reason: "network", source: "openrouter" } }, started: true },
    { id: "classifier-test-button-unauthorized", outcome: { kind: "done", result: { ok: false, reason: "http", source: "custom", status: 401 } }, started: true },
    { id: "classifier-test-button-forbidden", outcome: { kind: "done", result: { ok: false, reason: "http", source: "custom", status: 403 } }, started: true },
    { id: "classifier-test-button-not-found", outcome: { kind: "done", result: { ok: false, reason: "http", status: 404 } }, started: true },
    { id: "classifier-test-button-http-error", outcome: { kind: "done", result: { ok: false, reason: "http", source: "vercel", status: 502 } }, started: true },
    { id: "classifier-test-button-http-no-status", outcome: { kind: "done", result: { ok: false, reason: "http" } }, started: true },
    { id: "classifier-test-button-failed", outcome: failed, started: true },
  ],
];

export const classifierTestButtonStates = classifierTestButtonColumns.flat();

export function classifierTestButtonDirectory(id: string): string | undefined {
  return id === classifierTestButtonStates[0].id ? undefined : `/nodes/123456789abc/${id}`;
}
