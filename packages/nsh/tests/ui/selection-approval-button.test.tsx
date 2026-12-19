import { expectReactBox } from "../helpers/react-box";
import { describe, expect, test } from "nsh/test";
import type { App } from "nsh/test";

import type { ChatQuoteAnchor } from "@/lib/chatQuoteAnchor";

import { PROBE_KEY } from "../../harness/probe";
import { APPROVAL_DIRECTORY, selectionApprovalButtonStates } from "../../src/ui/selection-approval-button.states";
import interactions from "../../units/selection-approval-button/interactions.json";
import reactDark from "../../units/selection-approval-button/react.dark.layout.json";
import reactLight from "../../units/selection-approval-button/react.light.layout.json";
import { openUnit, probeCount } from "../helpers/open-unit";

const UNIT = "selection-approval-button";
const labelOf = (id: string) => selectionApprovalButtonStates.find((state) => state.id === id)?.reply.prompt.trim();
const ATTACH_FAILED = "Impossible de joindre le commentaire. Raccourcissez-le ou retirez du contexte joint, puis réessayez.";
const NO_ROOM = "Impossible d'enregistrer le commentaire : les commentaires non envoyés occupent tout l'espace disponible. Envoyez-en ou supprimez-en quelques-uns, dans cette session ou une autre, puis réessayez.";

type ReferenceNode = {
  testID: string;
  bounds: { height: number };
  background: string | null;
  text: string | null;
  states?: { hover?: { background: string | null } };
};
const reference = { light: reactLight, dark: reactDark };

function referenceNode(theme: keyof typeof reference, id: string): ReferenceNode {
  const node = reference[theme].nodes.find((candidate: ReferenceNode) => candidate.testID === id);
  if (!node) throw new Error(`Missing ${id} in the ${theme} React reference`);
  return node;
}

function canvasColor(color: string | null) {
  if (!color || color.length !== 9) return color;
  const alpha = parseInt(color.slice(7, 9), 16);
  if (!alpha) return null;
  return [1, 3, 5].map((index) => Math.round(parseInt(color.slice(index, index + 2), 16) * alpha / 255)).concat(alpha);
}

async function openApproval(colorScheme: "light" | "dark" = "light", platform: "linux" | "macos" = "linux") {
  const app = await openUnit(UNIT, { platform, colorScheme, clock: {} });
  await app.waitFor(`id:${UNIT}-desktop`);
  return app;
}

async function play(app: App, name: string) {
  const interaction = interactions.find(({ id }) => id === `${UNIT}-${name}`);
  if (!interaction) throw new Error(`Missing interaction: ${name}`);
  for (const step of interaction.steps) {
    if ("hover" in step && step.hover) await app.hover(`id:${step.hover}`);
    else if ("press" in step && step.press) await app.press(`id:${step.press}`);
    else if ("key" in step && step.key) await app.keyboard.press(step.key.toLowerCase());
    else if (step.waitFor) await app.waitFor(`id:${step.waitFor}`);
  }
  return interaction.from;
}

function draftPayloads(app: App, id: string) {
  const prefix = `${id}:draft:`;
  return (app.storage()[PROBE_KEY] ?? "").split("\n")
    .filter((call) => call.startsWith(prefix))
    .map((call) => call.slice(prefix.length));
}

function expectApproval(app: App, id: string, sessionKey: string, fileLabel: string, code: string, text: string, anchor?: ChatQuoteAnchor) {
  const payload = draftPayloads(app, id).at(-1);
  if (!payload) throw new Error(`Missing draft payload for ${id}`);
  const saved = JSON.parse(payload);
  expect(saved).toMatchObject({
    target: { directory: APPROVAL_DIRECTORY, sessionKey },
    draft: { source: "chat-quote", fileLabel, code, text, startLine: 1, endLine: 1, language: "" },
  });
  expect(saved.draft.anchor).toEqual(anchor);
  expect(probeCount(app, `${id}:onSuccess`)).toBe(1);
  expect(app.shows(`id:${id}`)).toBe(false);
}

describe("SelectionApprovalButton", () => {
  for (const scheme of ["light", "dark"] as const) {
    test(`matches React's control heights, fills, and labels in ${scheme}`, async () => {
      const app = await openApproval(scheme);
      for (const { id, mobile } of selectionApprovalButtonStates) {
        const expected = referenceNode(scheme, id);
        const layout = app.layout(`id:${id}`);
        if (!layout) throw new Error(`Missing button: ${id}`);
        expectReactBox({ id: expected?.testID, height: layout.height }, { id: expected?.testID, height: expected.bounds.height });
        expect(canvasColor(app.viewStyle(`id:${id}`)?.backgroundColor ?? null)).toEqual(canvasColor(expected.background));
        expect(expected.text !== null).toBe(mobile);
      }
      expect(app.texts()).toEqual(selectionApprovalButtonStates.filter(({ mobile }) => mobile).map(({ id }) => labelOf(id)));
    });

    test(`shows the desktop label on hover and uses React's hover fill in ${scheme}`, async () => {
      const app = await openApproval(scheme);
      const id = await play(app, "hover");
      const expected = referenceNode(scheme, id).states?.hover?.background ?? null;
      expect(expected).not.toBeNull();
      expect(canvasColor(app.viewStyle(`id:${id}`)?.backgroundColor ?? null)).toEqual(canvasColor(expected));
      expect(app.texts().filter((text) => text === labelOf(id))).toHaveLength(1);
      expect(probeCount(app, `${id}:getSelection`)).toBe(0);
    });
  }

  test("all states expose an enabled button named by its reply", async () => {
    const app = await openApproval();
    for (const { id } of selectionApprovalButtonStates) {
      expect(app.accessibility(`id:${id}`)).toMatchObject({ role: "button", name: labelOf(id), disabled: false });
    }
  });

  for (const interaction of ["hover-leave", "hover-press", "escape", "blur"]) {
    test(`${interaction} dismisses the tooltip without approving`, async () => {
      const app = await openApproval();
      const id = await play(app, interaction);
      await app.waitUntil(() => !app.shows(`id:${id}-tooltip`));
      expect(probeCount(app, `${id}:getSelection`)).toBe(interaction === "hover-press" ? 1 : 0);
      expect(probeCount(app, `${id}:onSuccess`)).toBe(0);
      expect(app.shows(`id:${UNIT}-mobile-tooltip`)).toBe(false);
    });
  }

  for (const platform of ["linux", "macos"] as const) {
    test(`Tab gives the desktop trigger its keyboard focus fill and tooltip on ${platform}`, async () => {
      const app = await openApproval("light", platform);
      const id = await play(app, "focus");
      const hover = referenceNode("light", id).states?.hover?.background ?? null;
      expect(hover).not.toBeNull();
      expect(canvasColor(app.viewStyle(`id:${id}`)?.backgroundColor ?? null)).toEqual(canvasColor(hover));
      expect(probeCount(app, `${id}:getSelection`)).toBe(0);
    });
  }

  for (const interaction of ["desktop-press", "enter"]) {
    test(`${interaction} attaches one anchored quote with its reply to the pinned composer and restores focus`, async () => {
      const app = await openApproval();
      const id = await play(app, interaction);
      await app.waitUntil(() => probeCount(app, `${id}:focusInput`) === 1);
      expectApproval(app, id, "pinned-fork", "message-1", "picked", "Sounds good", {
        text: "picked", prefix: "before ", suffix: " after", start: 7,
      });
      expect(probeCount(app, `${id}:getSelection`)).toBe(1);
      expect(probeCount(app, `${id}:addDraft`)).toBe(1);
      const calls = app.storage()[PROBE_KEY].split("\n");
      expect(calls.indexOf(`${id}:focusInput`)).toBeGreaterThan(calls.indexOf(`${id}:onSuccess`));
    });
  }

  for (const interaction of ["mobile-press", "space"]) {
    test(`${interaction} attaches one page quote with its trimmed reply without focusing the composer`, async () => {
      const app = await openApproval();
      const id = await play(app, interaction);
      expectApproval(app, id, "mobile-btw", "message-1", "picked", "Ship this", {
        text: "picked", prefix: "", suffix: "", start: 0, page: { partId: "page-1" },
      });
      expect(probeCount(app, `${id}:getSelection`)).toBe(1);
      expect(probeCount(app, `${id}:addDraft`)).toBe(1);
      expect(probeCount(app, `${id}:focusInput`)).toBe(0);
    });
  }

  test("missing and empty selections leave the button in place without reading scope or reporting an error", async () => {
    const app = await openApproval();
    for (const interaction of ["hover-press", "empty-press"]) {
      const id = await play(app, interaction);
      expect(probeCount(app, `${id}:getSelection`)).toBe(1);
      expect(probeCount(app, `${id}:getScope`)).toBe(0);
      expect(probeCount(app, `${id}:onSuccess`)).toBe(0);
      expect(draftPayloads(app, id)).toEqual([]);
      expect(app.shows(`id:${id}`)).toBe(true);
    }
    expect(app.storage()[PROBE_KEY]).not.toContain("toast:");
  });

  for (const [failure, error, calls] of [["missing-scope", ATTACH_FAILED, 0], ["stale-scope", ATTACH_FAILED, 0], ["full", NO_ROOM, 1]] as const) {
    test(`${failure} reports the error and keeps the selection and focus in the menu`, async () => {
      const app = await openApproval();
      const id = await play(app, `${failure}-press`);
      await app.waitUntil(() => probeCount(app, `toast:error:${error}`) === 1);
      expect(probeCount(app, `${id}:getSelection`)).toBe(1);
      expect(probeCount(app, `${id}:getScope`)).toBe(1);
      expect(probeCount(app, `${id}:addDraft`)).toBe(calls);
      expect(probeCount(app, `${id}:onSuccess`)).toBe(0);
      expect(probeCount(app, `${id}:focusInput`)).toBe(0);
      expect(app.shows(`id:${id}`)).toBe(true);
    });
  }

  test("retries a full composer with the same quote and leaves null metadata empty", async () => {
    const app = await openApproval();
    const id = await play(app, "retry");
    expectApproval(app, id, "retry", "", "**picked**", "Sounds good");
    expect(probeCount(app, `${id}:addDraft`)).toBe(2);
    const payloads = draftPayloads(app, id);
    expect(payloads).toEqual([payloads[0], payloads[0]]);
    expect(probeCount(app, `toast:error:${NO_ROOM}`)).toBe(1);
  });
});
