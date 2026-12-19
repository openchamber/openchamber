import { expectReactBox } from "../helpers/react-box";
import { describe, expect, test } from "nsh/test";

import { composerSlotStates } from "../../src/ui/composer-slot.states";
import reactDark from "../../units/composer-slot/react.dark.layout.json";
import reactLight from "../../units/composer-slot/react.light.layout.json";
import { openUnit, probeCount } from "../helpers/open-unit";

const states = [...composerSlotStates];

describe("ComposerSlot", () => {
  for (const [scheme, react] of [["light", reactLight], ["dark", reactDark]] as const) {
    test(`every state is drawn where React draws one, with React's height and fill, ${scheme}`, async () => {
      const app = await openUnit("composer-slot", { colorScheme: scheme, width: 640, height: 3200 });
      for (const { id } of states) {
        const expected = react.nodes.find((node: { testID: string | null }) => node.testID === id)!;
        expect(expected).toBeDefined();
        expectReactBox({ id, height: app.layout(`id:${id}`)?.height, fill: app.viewStyle(`id:${id}`)?.backgroundColor ?? null }, {
          id, height: expected.bounds.height, fill: expected.background,
        });
      }
    });
  }

  test("shows React's texts", async () => {
    const app = await openUnit("composer-slot", { width: 640, height: 3200 });
    const texts = app.texts();
    for (const { props } of states) {
      if (props.spaceArchiveName) expect(texts.some((text) => text.includes(props.spaceArchiveName ?? ""))).toBe(true);
    }
  });

  test("stops only the session named by the banner", async () => {
    const app = await openUnit("composer-slot", { width: 640, height: 3200 });
    const stop = "id:composer-slot-stop-read-only-stop";
    expect(app.accessibility(stop)?.role).toBe("button");
    expect(app.accessibility(stop)?.name).toBe("Stop generating");
    expect(app.count("id:composer-slot-archive-read-only-stop")).toBe(0);
    await app.press(stop);
    await app.waitUntil(() => probeCount(app, "composer-slot-stop:stop:composer-slot-stop") === 1);
    expect(probeCount(app, "composer-slot-owned:stop:composer-slot-owned")).toBe(0);
  });

  test("mounts the prompt editor only in writable fixture states", async () => {
    const app = await openUnit("composer-slot", { width: 640, height: 3200 });
    expect(app.count("id:composer-slot-read-only-editor")).toBe(0);
    expect(app.count("id:composer-slot-selection-editor")).toBe(0);
    expect(app.count("id:composer-slot-input-editor")).toBe(1);
    expect(app.count("id:composer-slot-expanded-editor")).toBe(1);
  });
});
