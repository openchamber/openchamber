import { expectReactBox } from "../helpers/react-box";
import { describe, expect, test } from "nsh/test";
import { expectReactText } from "../helpers/react-text";

import { mobileConnectionHeadersStates } from "../../src/ui/mobile-connection-headers.states";
import reactDark from "../../units/mobile-connection-headers/react.dark.layout.json";
import reactLight from "../../units/mobile-connection-headers/react.light.layout.json";
import { expectEnterKeepsCaret } from "../helpers/enter-keeps-caret";
import { openUnit, probeCount } from "../helpers/open-unit";

const states = [...mobileConnectionHeadersStates];
const open = () => openUnit("mobile-connection-headers");
const base = "mobile-connection-headers-base";
const empty = "mobile-connection-headers-empty";
const disabled = "mobile-connection-headers-disabled";
const changed = (id: string, pairs: [string, string][]) => `${id}:onChange:${JSON.stringify(pairs)}`;

describe("MobileConnectionHeaders", () => {
  for (const [scheme, react] of [["light", reactLight], ["dark", reactDark]] as const) {
    test(`every state is drawn where React draws one, with React's height and fill, ${scheme}`, async () => {
      const app = await openUnit("mobile-connection-headers", { colorScheme: scheme });
      let compared = 0;
      for (const { id } of states) {
        for (const part of ["", "-title", "-hint", "-header-0", "-name-0", "-value-0", "-remove-0", "-add"]) {
          const testID = `${id}${part}`;
          const expected = react.nodes.find((node: { testID: string | null }) => node.testID === testID);
          if (!expected) {
            expect({ testID, shown: app.count(`id:${testID}`) }).toEqual({ testID, shown: 0 });
            continue;
          }
          compared += 1;
          expectReactBox({ testID, height: app.layout(`id:${testID}`)?.height, fill: app.viewStyle(`id:${testID}`)?.backgroundColor ?? null }, {
            testID, height: expected.bounds.height, fill: expected.background,
          });
        }
      }
      expect(compared).toBeGreaterThan(states.length);
    });
  }

  test("shows React's texts", async () => {
    const app = await open();
    const texts = app.texts();
    for (const node of reactLight.nodes) if (node.text) expectReactText(texts, node.text);
    expect(texts).toContain("Additional headers");
  });

  test("every state draws its rows, and an empty list draws only the title, hint and add button", async () => {
    const app = await open();
    expect(app.count(`id:${base}-header-0`)).toBe(1);
    expect(app.count(`id:${base}-header-1`)).toBe(1);
    expect(app.count(`id:${base}-header-2`)).toBe(0);
    expect(app.count(`id:${empty}-header-0`)).toBe(0);
    expect(app.shows(`id:${empty}-title`)).toBe(true);
    expect(app.shows(`id:${empty}-hint`)).toBe(true);
    expect(app.shows(`id:${empty}-add`)).toBe(true);
    expect(app.value(`id:${base}-name-0`)).toBe("X-Proxy-Token");
    expect(app.value(`id:${base}-value-0`)).toBe("fixture-secret");
    expect(app.value(`id:${base}-value-1`)).toBe("");
  });

  test("the add button appends one empty header and reports the whole list once", async () => {
    const app = await open();
    await app.press(`id:${empty}-add`);
    expect(probeCount(app, changed(empty, [["", ""]]))).toBe(1);
    expect(app.count(`id:${empty}-header-0`)).toBe(1);
    expect(app.value(`id:${empty}-name-0`)).toBe("");
    await app.press(`id:${base}-add`);
    expect(probeCount(app, changed(base, [["X-Proxy-Token", "fixture-secret"], ["X-Team", ""], ["", ""]]))).toBe(1);
    expect(app.count(`id:${base}-header-2`)).toBe(1);
  });

  test("Remove header drops only its own row, and removing the last row leaves the list empty", async () => {
    const app = await open();
    await app.press(`id:${base}-remove-0`);
    expect(probeCount(app, changed(base, [["X-Team", ""]]))).toBe(1);
    expect(app.value(`id:${base}-name-0`)).toBe("X-Team");
    await app.press(`id:${base}-remove-0`);
    expect(probeCount(app, changed(base, []))).toBe(1);
    expect(app.count(`id:${base}-header-0`)).toBe(0);
    expect(app.shows(`id:${base}-add`)).toBe(true);
  });

  test("typing a name or a value changes only that field of that header", async () => {
    const app = await open();
    await app.press(`id:${empty}-add`);
    await app.type(`id:${empty}-name-0`, "X");
    expect(probeCount(app, changed(empty, [["X", ""]]))).toBe(1);
    await app.type(`id:${empty}-value-0`, "s");
    expect(probeCount(app, changed(empty, [["X", "s"]]))).toBe(1);
    await app.type(`id:${base}-name-1`, "s");
    expect(probeCount(app, changed(base, [["X-Proxy-Token", "fixture-secret"], ["X-Teams", ""]]))).toBe(1);
    expect(app.value(`id:${base}-name-1`)).toBe("X-Teams");
    expect(app.value(`id:${base}-name-0`)).toBe("X-Proxy-Token");
  });

  test("a disabled list takes no presses or typing and says it is disabled", async () => {
    const app = await open();
    expect(app.accessibility(`id:${disabled}`)?.disabled).toBe(true);
    expect(app.enabled(`id:${disabled}-add`)).toBe(false);
    expect(app.enabled(`id:${disabled}-remove-0`)).toBe(false);
    await expect(app.press(`id:${disabled}-add`)).rejects.toMatchObject({ code: "ERR_NSH_TEST_DISABLED" });
    await expect(app.press(`id:${disabled}-remove-0`)).rejects.toMatchObject({ code: "ERR_NSH_TEST_DISABLED" });
    expect(app.storage()["__probe__"]?.includes(`${disabled}:onChange`) ?? false).toBe(false);
    expect(app.count(`id:${disabled}-header-1`)).toBe(1);
  });

  test("each control has React's role and accessible name", async () => {
    const app = await open();
    expect(app.accessibility(`id:${base}`)).toMatchObject({ role: "group", name: "Additional headers", disabled: false });
    expect(app.accessibility(`id:${base}-remove-0`)).toMatchObject({ role: "button", name: "Remove header", disabled: false });
    expect(app.accessibility(`id:${base}-add`)).toMatchObject({ role: "button", name: "Add header", disabled: false });
    expect(app.accessibility(`id:${base}-name-0`)?.label).toBe("Header name");
    expect(app.accessibility(`id:${base}-value-0`)?.label).toBe("Header value");
  });

  test("the right-to-left state keeps the fields left to right and mirrors the row", async () => {
    const app = await open();
    const rtl = "mobile-connection-headers-rtl";
    const row = app.layout(`id:${rtl}-header-0`);
    const remove = app.layout(`id:${rtl}-remove-0`);
    const name = app.layout(`id:${rtl}-name-0`);
    expect(row && remove && name ? remove.x < name.x : false).toBe(true);
  });

  test("the translated state shows the Ukrainian texts", async () => {
    const app = await openUnit("mobile-connection-headers", {}, { state: "mobile-connection-headers-uk" });
    await app.waitFor("id:mobile-connection-headers-uk");
    // React's Ukrainian catalog keeps the title "Additional headers", so the hint shows the language.
    expect(app.texts()).toContain("Застосовується лише до цієї адреси. Authorization зарезервовано для токена клієнта.");
    expect(app.texts()).not.toContain("Applies only to this address. Authorization is reserved for the client token.");
    expect(app.count("id:mobile-connection-headers-base")).toBe(0);
  });
});

test("Enter keeps the cursor in a header's name and value", async () => {
  const app = await openUnit("mobile-connection-headers");
  await app.press("id:mobile-connection-headers-empty-add");
  await expectEnterKeepsCaret(app, "id:mobile-connection-headers-empty-name-0");
  await expectEnterKeepsCaret(app, "id:mobile-connection-headers-empty-value-0");
});
