import { expectReactBox } from "../helpers/react-box";
import { describe, expect, test } from "nsh/test";
import type { App } from "nsh/test";

import { enrolmentAcceptedCode, enrolmentRejectedCode, enrolmentRequestStates } from "../../src/ui/enrolment-request.states";
import interactions from "../../units/enrolment-request/interactions.json";
import reactDark from "../../units/enrolment-request/react.dark.layout.json";
import reactLight from "../../units/enrolment-request/react.light.layout.json";
import { openUnit, probeCount } from "../helpers/open-unit";

const base = "enrolment-request-base";
const choose = "enrolment-request-choose";
const busy = "enrolment-request-busy";
const chooseBusy = "enrolment-request-choose-busy";
const wrongCode = "Код не збігається. Перевірте його на новому пристрої.";
const byId = (id: string) => `id:${id}`;

// The fixture draws only once its language has loaded, after openUnit has measured it, and frames below the viewport
// are left out. Open tall enough for every frame and wait for the last one.
const VIEWPORT_HEIGHT = 2000;

async function openRequest(scheme: "light" | "dark" = "light") {
  const app = await openUnit("enrolment-request", { colorScheme: scheme, height: VIEWPORT_HEIGHT });
  for (const { id } of enrolmentRequestStates) await app.waitFor(byId(`${id}-frame`));
  return app;
}

const after = new Map<string, (app: App, from: string) => void>([
  ["enrolment-request-code-ready", (app, from) => {
    expect(app.enabled(byId(`${from}-approve`))).toBe(true);
    expect(app.value(byId(`${from}-code`))).toBe(enrolmentAcceptedCode);
    expect(probeCount(app, `approve:${from}`)).toBe(0);
  }],
  ["enrolment-request-code-approved", (app, from) => {
    expect(probeCount(app, `approve:${from}`)).toBe(1);
    expect(probeCount(app, `submitted:${from}:${enrolmentAcceptedCode}`)).toBe(1);
    expect(app.value(byId(`${from}-code`))).toBe("");
    expect(app.enabled(byId(`${from}-approve`))).toBe(false);
  }],
  ["enrolment-request-code-error", (app, from) => {
    expect(probeCount(app, `approve:${from}`)).toBe(1);
    expect(probeCount(app, `submitted:${from}:${enrolmentRejectedCode}`)).toBe(1);
    expect(app.value(byId(`${from}-code`))).toBe(enrolmentRejectedCode);
    expect(app.texts()).toContain(wrongCode);
  }],
  ["enrolment-request-compare", (app, from) => {
    expect(probeCount(app, `match:${from}`)).toBe(1);
    expect(app.shows(byId(`${from}-code`))).toBe(false);
    expect(app.count(byId(`${from}-choice-0`))).toBe(1);
    expect(app.count(byId(`${from}-choice-1`))).toBe(1);
    expect(app.count(byId(`${from}-choice-2`))).toBe(1);
  }],
  ["enrolment-request-match-confirmed", (app, from) => {
    expect(probeCount(app, `choice:${from}:N3J8WX`)).toBe(1);
    expect(app.shows(byId(from))).toBe(false);
  }],
  ["enrolment-request-match-rejected", (app, from) => {
    expect(probeCount(app, `deny:${from}`)).toBe(1);
    expect(app.shows(byId(from))).toBe(false);
  }],
  ["enrolment-request-declined", (app, from) => {
    expect(probeCount(app, `deny:${from}`)).toBe(1);
    expect(app.shows(byId(from))).toBe(false);
  }],
  ["enrolment-request-scan-hover", (app, from) => {
    const scan = reactLight.nodes.find((node: { testID: string | null }) => node.testID === `${from}-scan`);
    expectReactBox({ id: `${from}-scan`, hover: app.viewStyle(byId(`${from}-scan`))?.backgroundColor ?? null }, {
      id: `${from}-scan`, hover: scan?.states.hover.background,
    });
    expect(probeCount(app, `scan:${from}`)).toBe(0);
  }],
  ["enrolment-request-scan-pressed", (app, from) => {
    expect(probeCount(app, `scan:${from}`)).toBe(1);
    expect(probeCount(app, `approve:${from}`)).toBe(0);
  }],
  ["enrolment-request-approval-awaits-owner", (app, from) => {
    expect(probeCount(app, `submitted:${from}:${enrolmentAcceptedCode}`)).toBe(1);
    expect(app.value(byId(`${from}-code`))).toBe(enrolmentAcceptedCode);
    expect(app.accessibility(byId(`${from}-approve`))?.disabled).toBe(true);
    expect(app.accessibility(byId(`${from}-deny`))?.disabled).toBe(true);
  }],
  ["enrolment-request-approval-finished", (app, from) => {
    expect(probeCount(app, `approve:${from}`)).toBe(1);
    expect(app.value(byId(`${from}-code`))).toBe("");
    expect(app.accessibility(byId(`${from}-deny`))?.disabled).toBe(false);
  }],
]);

describe("EnrolmentRequest", () => {
  for (const [scheme, react] of [["light", reactLight], ["dark", reactDark]] as const) {
    test(`every state has React's height and fill, ${scheme}`, async () => {
      const app = await openRequest(scheme);
      for (const { id } of enrolmentRequestStates) {
        const expected = react.nodes.find((node: { testID: string | null }) => node.testID === id);
        expect(expected).toBeDefined();
        expectReactBox({ id, height: app.layout(byId(id))?.height, fill: app.viewStyle(byId(id))?.backgroundColor ?? null }, {
          id, height: expected?.bounds.height, fill: expected?.background,
        });
      }
    });
  }

  test("shows React's texts and leaves the waiting dots out of its accessible name", async () => {
    const app = await openRequest();
    const texts = app.texts();
    expect(reactLight.nodes.some((node: { testID?: string | null; text?: string | null }) => node.testID === `${base}-title` && Boolean(node.text))).toBe(true);
    for (const node of reactLight.nodes) {
      if (!node.text) continue;
      if (node.testID === "enrolment-request-waiting-status") {
        const label = node.text.replace(/\u00a0\.*$/, "");
        expect(app.accessibility(byId(node.testID))?.name).toBe(label);
        expect(texts.some((text) => text.startsWith(label))).toBe(true);
      } else {
        expect(texts).toContain(node.text);
      }
    }
  });

  for (const { id, from, steps } of interactions) {
    test(id, async () => {
      const app = await openRequest();
      for (const step of steps) {
        if ("type" in step && step.type !== undefined) await app.type(byId(step.type), step.text);
        else if ("key" in step && step.key !== undefined) await app.keyboard.press(step.key === "Enter" ? "return" : step.key);
        else if ("press" in step && step.press !== undefined) await app.press(byId(step.press));
        else if ("hover" in step && step.hover !== undefined) await app.hover(byId(step.hover));
        else if ("waitFor" in step && step.waitFor !== undefined) await app.waitFor(byId(step.waitFor));
      }
      const assertResult = after.get(id);
      if (!assertResult) throw new Error(`Missing result for ${id}`);
      assertResult(app, from);
    });
  }

  test("only a complete code submits; a successful retry clears both the error and the input", async () => {
    const app = await openRequest();
    const code = byId(`${base}-code`);
    await app.type(code, "abc- EF");
    await app.submit(code);
    expect(probeCount(app, `approve:${base}`)).toBe(0);
    await app.clear(code);
    await app.type(code, enrolmentRejectedCode);
    await app.submit(code);
    await app.waitFor(byId(`${base}-error`));
    await app.clear(code);
    await app.type(code, enrolmentAcceptedCode);
    expect(app.shows(byId(`${base}-error`))).toBe(true);
    await app.submit(code);
    expect(probeCount(app, `approve:${base}`)).toBe(2);
    expect(app.shows(byId(`${base}-error`))).toBe(false);
    expect(app.value(code)).toBe("");
  });

  test("typing past the input limit does not replace the end of the submitted code", async () => {
    const app = await openRequest();
    const code = `${enrolmentAcceptedCode}--`;
    await app.type(byId(`${base}-code`), `${code}Z`);
    await app.submit(byId(`${base}-code`));
    expect(probeCount(app, `approve:${base}`)).toBe(1);
    expect(probeCount(app, `submitted:${base}:${code}`)).toBe(1);
  });

  test("busy keeps the code editable but blocks keyboard submission and all button presses", async () => {
    const app = await openRequest();
    await app.type(byId(`${busy}-code`), enrolmentAcceptedCode);
    expect(app.value(byId(`${busy}-code`))).toBe(enrolmentAcceptedCode);
    await app.submit(byId(`${busy}-code`));
    for (const button of [
      `${busy}-approve`, `${busy}-scan`, `${busy}-match`, `${busy}-deny`,
      `${chooseBusy}-choice-0`, `${chooseBusy}-choice-1`, `${chooseBusy}-choice-2`, `${chooseBusy}-none`,
    ]) {
      const target = byId(button);
      expect(app.accessibility(target)?.disabled).toBe(true);
      await expect(app.press(target)).rejects.toMatchObject({ code: "ERR_NSH_TEST_DISABLED" });
    }
    for (const action of ["approve", "scan", "match", "deny"]) expect(probeCount(app, `${action}:${busy}`)).toBe(0);
    expect(probeCount(app, `deny:${chooseBusy}`)).toBe(0);
    for (const code of ["K7M4PT", "N3J8WX", "D9Q6ZR"]) expect(probeCount(app, `choice:${chooseBusy}:${code}`)).toBe(0);
  });

  test("controls expose the translated names, and each branch has only the applicable actions", async () => {
    const app = await openRequest();
    for (const [id, name] of [
      [`${base}-approve`, "Підтвердити"], [`${base}-scan`, "Сканувати його QR"],
      [`${base}-match`, "Звірити коди"], [`${base}-deny`, "Відхилити"],
      [`${choose}-choice-0`, "K7M 4PT"], [`${choose}-choice-1`, "N3J 8WX"], [`${choose}-choice-2`, "D9Q 6ZR"],
      [`${choose}-none`, "Жоден із цих"],
    ]) {
      expect(app.accessibility(byId(id))).toMatchObject({ role: "button", name });
    }
    expect(app.accessibility(`${byId(base)} >> label:Код, показаний на Atlas`)?.name).toBe("Код, показаний на Atlas");
    expect(app.accessibility("id:enrolment-request-no-scan >> label:Код, показаний на Новий пристрій")?.name).toBe("Код, показаний на Новий пристрій");
    expect(app.shows(byId(`${choose}-code`))).toBe(false);
    expect(app.shows(byId("enrolment-request-no-scan-scan"))).toBe(false);
    expect(app.shows(byId("enrolment-request-lost-match"))).toBe(false);
    expect(app.shows(byId("enrolment-request-choose-empty-choice-0"))).toBe(false);
    expect(app.shows(byId("enrolment-request-choose-empty-none"))).toBe(true);
  });
});
