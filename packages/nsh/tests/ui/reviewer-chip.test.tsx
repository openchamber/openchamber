import { describe, expect, test } from "nsh/test";

import { failedReviewerAvatar, reviewerChipStates } from "../../src/ui/reviewer-chip.states";
import interactions from "../../units/reviewer-chip/interactions.json";
import reactDark from "../../units/reviewer-chip/react.dark.layout.json";
import reactLight from "../../units/reviewer-chip/react.light.layout.json";
import { openUnit } from "../helpers/open-unit";
import { expectReferenceBoxes } from "../helpers/react-reference";
import type { ReferenceDump } from "../helpers/react-reference";

type ReviewerReferenceDump = { nodes: (ReferenceDump["nodes"][number] & { text?: string })[] };

/** The engine names an inline image by a digest of its bytes. */
const FAILED_IMAGE_KEY = `data:image/png;nsh-key=${crypto.createHash("sha256").update(Uint8Array.fromBase64(failedReviewerAvatar.split(",")[1])).digest("hex").slice(0, 32)}`;

describe("Reviewer chip", () => {
  for (const scheme of ["light", "dark"] as const) {
    test(`the chips, avatars and markers match React's heights and fills in ${scheme}`, async () => {
      const reference: ReviewerReferenceDump = scheme === "light" ? reactLight : reactDark;
      const app = await openUnit("reviewer-chip", { colorScheme: scheme });
      await app.waitFor("id:reviewer-chip-rtl");
      await app.failImages(FAILED_IMAGE_KEY);
      for (const { id } of reviewerChipStates) expect(app.count(`id:${id}`)).toBe(1);
      expectReferenceBoxes(app, reference);
      for (const node of reference.nodes) if (node.text) expect(app.texts()).toContain(node.text);
    });
  }

  test("a failed avatar shows the initial until the reviewer gets a new avatar URL", async () => {
    const app = await openUnit("reviewer-chip", { clock: {} }, { replaceAvatar: "true" });
    await app.waitFor("id:reviewer-chip-broken-avatar");
    await app.failImages(FAILED_IMAGE_KEY);
    expect(app.count("id:reviewer-chip-person-avatar")).toBe(0);
    expect(app.count("id:reviewer-chip-avatar-avatar")).toBe(1);
    expect(app.texts()).toContain("N");
    expect(app.texts()).toContain("nora");
    await app.clock?.runFor(1000);
    expect(app.count("id:reviewer-chip-broken-avatar")).toBe(1);
    expect(app.texts()).not.toContain("N");
    expect(app.texts()).toContain("nora");
  });

  test("the login and each localized state are readable without adding a button", async () => {
    const app = await openUnit("reviewer-chip");
    await app.waitFor("id:reviewer-chip-rtl");
    expect(app.accessibility("id:reviewer-chip-person-login")?.name).toBe("ada");
    expect(app.count("id:reviewer-chip-unstated-marker")).toBe(0);
    expect(app.count("role:button")).toBe(0);
    for (const [row, label] of [
      ["approved", "تمت الموافقة"],
      ["narrow", "طُلبت تغييرات"],
      ["commented", "تم التعليق"],
      ["pending", "بانتظار المراجعة"],
      ["dismissed", "تم الإلغاء"],
      ["rtl", "تمت الموافقة"],
    ]) {
      const marker = app.accessibility(`id:reviewer-chip-${row}-marker`);
      expect({ row, role: marker?.role, name: marker?.name }).toEqual({ row, role: "text", name: label });
    }
  });

  test("hovering reveals the review status, then moving away hides it", async () => {
    const app = await openUnit("reviewer-chip", { clock: {} });
    const tooltip = "text:بانتظار المراجعة";
    await app.waitFor(`id:${interactions[0].from}`);
    expect(app.shows(tooltip)).toBe(false);
    for (const step of interactions[0].steps) await app.hover(`id:${step.hover}`);
    await app.clock?.runFor(800);
    expect(app.shows(tooltip)).toBe(true);
    await app.hover("id:reviewer-chip-person");
    await app.clock?.runFor(300);
    expect(app.shows(tooltip)).toBe(false);
  });
});
