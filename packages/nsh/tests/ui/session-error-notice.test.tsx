import { expectReactBox } from "../helpers/react-box";
import { describe, expect, test } from "nsh/test";

import { findRecordedTurnError, readLastMessageState, scheduleUnansweredRechecks } from "@/components/chat/sessionErrorNoticeState";
import type { Message } from "@/lib/opencode/model";

import { sessionErrorNoticeStates } from "../../src/ui/session-error-notice.states";
import interactions from "../../units/session-error-notice/interactions.json";
import reactDark from "../../units/session-error-notice/react.dark.layout.json";
import reactLight from "../../units/session-error-notice/react.light.layout.json";
import { openUnit, probeCount } from "../helpers/open-unit";

const unit = "session-error-notice";
const statusButton = `id:${unit}-diagnostics-status`;
const responseTrigger = `id:${unit}-response-response-trigger`;
const responseBody = `id:${unit}-response-response-body`;
const longToggle = `id:${unit}-long-error-toggle`;
const noReply = `id:${unit}-unanswered`;
const longError = sessionErrorNoticeStates.find(({ id }) => id === `${unit}-long`)?.props.latestError?.error?.message;

const normalizeNoticeText = (text: string) => text.replace(/\s+/g, " ").trim();

function isExpanded(app: Awaited<ReturnType<typeof openUnit>>, selector: string, name: string, expanded: boolean) {
  expect(app.accessibility(selector)).toMatchObject({ role: "button", name, expanded });
}

describe("SessionErrorNotice", () => {
  for (const [scheme, react] of [["light", reactLight], ["dark", reactDark]] as const) {
    test(`every state is drawn where React draws one, with React's height and fill, ${scheme}`, async () => {
      const app = await openUnit(unit, { colorScheme: scheme });
      await app.waitFor(noReply);
      for (const { id, visible } of sessionErrorNoticeStates) {
        const frame = `${id}-frame`;
        if (!react.nodes.some((node: { testID: string | null }) => node.testID === frame)) throw new Error(`Missing React layout for ${frame}`);
        expect(app.count(`id:${frame}`)).toBe(1);
        const expected = react.nodes.find((node: { testID: string | null }) => node.testID === id);
        if (!visible) {
          expect(expected).toBeUndefined();
          expect({ id, shown: app.count(`id:${id}`) }).toEqual({ id, shown: 0 });
          continue;
        }
        if (!expected) throw new Error(`Missing React notice for ${id}`);
        const bounds = app.layout(`id:${id}`);
        expect(bounds).not.toBeNull();
        expectReactBox({ id: expected?.testID, height: bounds?.height }, { id: expected?.testID, height: expected.bounds.height });
        expectReactBox({ id, fill: app.viewStyle(`id:${id}`)?.backgroundColor ?? null }, { id, fill: expected.background });
      }
    });
  }

  test("shows React's texts", async () => {
    const app = await openUnit(unit);
    await app.waitFor(noReply);
    const texts = app.texts();
    for (const node of reactLight.nodes) if (node.text) expect(texts).toContain(normalizeNoticeText(node.text));
  });

  test("a current reported failure supersedes the stored error and keeps its response body", async () => {
    const id = `${unit}-reported-over-recorded`;
    const app = await openUnit(unit, {}, { case: id });
    expect(app.texts()).toContain("ProviderError: Rate limit reached");
    expect(app.texts()).not.toContain("Quota exceeded");
    await app.press(`id:${id}-response-trigger`);
    expect(app.texts()).toContain('{\n  "code": 429,\n  "message": "Rate limit reached"\n}');
  });

  test("opens diagnostics once per press and omits the action when unavailable or when the error has details", async () => {
    const app = await openUnit(unit);
    expect(app.accessibility(statusButton)).toMatchObject({ role: "button", name: "Show diagnostic timeline", disabled: false });
    expect(app.count(`id:${unit}-response-status`)).toBe(0);
    expect(app.count(`id:${unit}-no-details-status`)).toBe(0);
    await app.press(statusButton);
    expect(probeCount(app, `${unit}-diagnostics-status`)).toBe(1);
    expect(probeCount(app, `${unit}-no-details-status`)).toBe(0);
  });

  for (const { id, from, steps } of interactions) {
    test(id, async () => {
      const app = await openUnit(unit, {}, { case: from });
      if (from.endsWith("-response")) isExpanded(app, responseTrigger, "Show response details", false);
      if (from.endsWith("-long")) isExpanded(app, longToggle, "Show full error", false);
      for (const step of steps) {
        if ("press" in step && step.press) await app.press(`id:${step.press}`);
        if ("hover" in step) await app.hover(`id:${step.hover}`);
        if ("focus" in step && step.focus) await app.keyboard.press("tab");
        if ("key" in step && step.key) await app.keyboard.press(step.key.toLowerCase());
        if ("waitFor" in step && step.waitFor) await app.waitFor(`id:${step.waitFor}`);
      }

      if (from.endsWith("-response")) {
        const open = id.endsWith("-open");
        isExpanded(app, responseTrigger, open ? "Hide response details" : "Show response details", open);
        expect(app.count(responseBody)).toBe(open ? 1 : 0);
        if (open) expect(app.texts()).toContain('{\n  "code": 429,\n  "message": "Rate limit reached"\n}');
      } else if (from.endsWith("-long")) {
        const open = id.endsWith("-open");
        isExpanded(app, longToggle, open ? "Show less" : "Show full error", open);
        expect(app.texts().includes(normalizeNoticeText(longError ?? ""))).toBe(open);
      } else {
        expect(probeCount(app, `${unit}-diagnostics-status`)).toBe(id.endsWith("-keyboard") ? 1 : 0);
      }
    });
  }

  test("checks again at 0, 10 and 30 seconds after the five-second threshold even when the network fails", async () => {
    const app = await openUnit(unit, { clock: { time: 100_000 } }, { case: `${unit}-unanswered`, timed: "true", offline: "true" });
    await app.clock?.runFor(4_999);
    expect(app.count(noReply)).toBe(0);
    expect(probeCount(app, `${unit}-unanswered-refetch`)).toBe(0);
    await app.clock?.runFor(100);
    expect(app.count(noReply)).toBe(1);
    expect(probeCount(app, `${unit}-unanswered-refetch`)).toBe(1);
    await app.clock?.runFor(10_000);
    expect(probeCount(app, `${unit}-unanswered-refetch`)).toBe(2);
    await app.clock?.runFor(20_000);
    expect(probeCount(app, `${unit}-unanswered-refetch`)).toBe(3);
  });

  test("clears the notice and cancels future reads when a recheck recovers a reply", async () => {
    const app = await openUnit(unit, { clock: { time: 100_000 } }, { case: `${unit}-unanswered`, timed: "true", recover: "true" });
    await app.clock?.runFor(5_100);
    expect(app.count(noReply)).toBe(1);
    await app.clock?.runFor(10_000);
    expect(app.count(noReply)).toBe(0);
    await app.clock?.runFor(20_000);
    expect(probeCount(app, `${unit}-unanswered-refetch`)).toBe(2);
  });

  test("does not claim that a reply is missing without a message reader", async () => {
    const app = await openUnit(unit, { clock: { time: 100_000 } }, { case: `${unit}-unanswered`, noReader: "true" });
    await app.clock?.runFor(5_100);
    expect(app.count(noReply)).toBe(0);
  });
});

describe("session error history", () => {
  const optimisticTime = { created: 1_000, completed: 0 };
  const prompt: Message = { id: "prompt", sessionID: "session", role: "user", time: optimisticTime };
  const reply: Message = {
    id: "reply", sessionID: "session", role: "assistant", time: { created: 2_000 },
    agent: "build", modelID: "model", providerID: "provider", cost: 0,
    tokens: { input: 0, output: 0, reasoning: 0, cache: { read: 0, write: 0 } },
  };
  const quota = { type: "provider", message: "Quota exceeded" };
  const failed: Message = { id: "failed", sessionID: "session", role: "idle", time: { created: 4_000 }, outcome: "failed", error: quota };

  test("uses creation for prompts and unfinished replies, and completion for finished replies", () => {
    expect(readLastMessageState(prompt)).toEqual({ role: "user", timestamp: 1_000, hasError: false });
    expect(readLastMessageState(reply)?.timestamp).toBe(2_000);
    expect(readLastMessageState({ ...reply, time: { created: 2_000, completed: 3_000 } })?.timestamp).toBe(3_000);
    expect(readLastMessageState(null)).toBeNull();
  });

  test("ignores superseded failures and handles older records with no error payload", () => {
    expect(findRecordedTurnError([prompt, failed])).toEqual(quota);
    expect(findRecordedTurnError([prompt, failed, { ...failed, id: "interrupted", outcome: "interrupted", error: undefined }])).toBeNull();
    expect(findRecordedTurnError([failed, prompt])).toBeNull();
    expect(findRecordedTurnError([failed, reply])).toBeNull();
    expect(findRecordedTurnError([prompt, { ...failed, error: undefined }])).toBeNull();
    expect(findRecordedTurnError(undefined)).toBeNull();
  });

  test("ignores a recheck that was already in flight when canceled", async () => {
    const timers: (() => void)[] = [];
    let resolveRead: (() => void) | undefined;
    let settlements = 0;
    const scheduler = {
      setTimeout: (callback: () => void) => timers.push(callback),
      clearTimeout: () => undefined,
    };
    const cancel = scheduleUnansweredRechecks(
      () => new Promise<void>((resolve) => { resolveRead = resolve; }),
      scheduler,
      () => { settlements += 1; },
      [0],
    );
    timers[0]();
    cancel();
    resolveRead?.();
    await Promise.resolve();
    expect(settlements).toBe(0);
  });
});
