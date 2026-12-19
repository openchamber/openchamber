import { expectReactBox } from "../helpers/react-box";
import { describe, expect, test } from "nsh/test";

import { heartbeatLifecycleId, mobileConnectionHeartbeatStates } from "../../src/ui/mobile-connection-heartbeat.states";
import reactDark from "../../units/mobile-connection-heartbeat/react.dark.layout.json";
import reactLight from "../../units/mobile-connection-heartbeat/react.light.layout.json";
import { headless, openUnit, probeCount } from "../helpers/open-unit";

const states = [...mobileConnectionHeartbeatStates];
const live = () => openUnit(heartbeatLifecycleId, { clock: {} });
const PING = "heartbeat-ping";
const ABORT = "heartbeat-abort";
const RESPONSE_TIME = "label:Response time 42 ms";

describe("MobileConnectionHeartbeat", () => {
  for (const [scheme, react] of [["light", reactLight], ["dark", reactDark]] as const) {
    test(`every state is drawn where React draws one, with React's height and fill, ${scheme}`, async () => {
      const app = await openUnit("mobile-connection-heartbeat", { colorScheme: scheme });
      for (const { id } of states) {
        const expected = react.nodes.find((node: { testID: string | null }) => node.testID === id);
        expect(expected).toBeDefined();
        const layout = app.layout(`id:${id}`);
        expectReactBox({ id, width: layout?.width, height: layout?.height, fill: app.viewStyle(`id:${id}`)?.backgroundColor ?? null }, {
          id, width: expected?.bounds.width, height: expected?.bounds.height, fill: expected?.background,
        });
      }
    });
  }

  test("shows React's texts", async () => {
    const app = await openUnit("mobile-connection-heartbeat");
    await app.waitFor("id:mobile-connection-heartbeat-answered-digit-0");
    await app.waitFor("id:mobile-connection-heartbeat-unanswered-no-answer");
    const texts = app.texts();
    for (const node of reactLight.nodes) {
      if (node.text) expect(texts.map((text) => text.trim())).toContain(node.text.trim());
    }
    const answered = states.filter((state) => state.latency === 42);
    expect(app.count(RESPONSE_TIME)).toBe(answered.length);
    for (const index of answered.keys()) {
      expect(app.accessibility(`${RESPONSE_TIME} >> nth=${index}`)?.name).toBe("Response time 42 ms");
    }
  });

  test("an initially inactive app has a quiet trace with neither a latency nor a timeout verdict", async () => {
    const app = await openUnit("mobile-connection-heartbeat-inactive", { clock: {} });
    await app.wait(9_000);
    expect(app.count("id:mobile-connection-heartbeat-inactive")).toBe(1);
    expect(app.count("id:mobile-connection-heartbeat-inactive-no-answer")).toBe(0);
    expect(app.count("id:mobile-connection-heartbeat-inactive-digit-0")).toBe(0);
  });

  test("background aborts the request and ignores its late answer; resume pings afresh", async () => {
    const app = await live();
    if (!headless(app)) return;
    expect(probeCount(app, PING)).toBe(1);
    await app.press("id:heartbeat-answer");
    expect(app.accessibility(RESPONSE_TIME)?.name).toBe("Response time 42 ms");
    await app.wait(4_000);
    expect(probeCount(app, PING)).toBe(2);

    await app.press("id:heartbeat-late-answer");
    await app.setLifecycle("background");
    expect(probeCount(app, ABORT)).toBe(1);
    await app.wait(500);
    const idle = app.workCounts().ops;
    await app.wait(5_000);
    expect(app.workCounts().ops).toBe(idle);
    expect(probeCount(app, PING)).toBe(2);
    expect(app.accessibility(RESPONSE_TIME)).toBeNull();

    await app.setLifecycle("active");
    expect(probeCount(app, PING)).toBe(3);
    expect(probeCount(app, ABORT)).toBe(1);
    expect(app.accessibility(RESPONSE_TIME)).toBeNull();
    expect(app.count("id:heartbeat-live-no-answer")).toBe(0);
  });

  for (const action of ["background", "unmount"]) {
    test(`${action} cancels the next scheduled ping`, async () => {
      const app = await live();
      if (action === "background" && !headless(app)) return;
      await app.press("id:heartbeat-answer");
      if (action === "background") await app.setLifecycle("background");
      else await app.press("id:heartbeat-unmount");
      await app.wait(5_000);
      expect(probeCount(app, PING)).toBe(1);
      expect(probeCount(app, ABORT)).toBe(0);
      expect(app.accessibility(RESPONSE_TIME)).toBeNull();
    });
  }

  test("unmount aborts a pending request and ignores its late answer", async () => {
    const app = await live();
    expect(probeCount(app, ABORT)).toBe(0);
    await app.press("id:heartbeat-unmount");
    expect(probeCount(app, ABORT)).toBe(1);
    await app.press("id:heartbeat-answer");
    await app.wait(5_000);
    expect(probeCount(app, PING)).toBe(1);
    expect(app.count("id:heartbeat-live")).toBe(0);
  });

  test("the request times out after five seconds and retries four seconds later", async () => {
    const app = await live();
    await app.wait(4_999);
    expect(app.count("id:heartbeat-live-no-answer")).toBe(0);
    await app.wait(1);
    expect(app.texts()).toContain("No answer");
    expect(probeCount(app, ABORT)).toBe(1);
    await app.press("id:heartbeat-answer");
    expect(app.accessibility(RESPONSE_TIME)).toBeNull();
    await app.wait(4_000);
    expect(probeCount(app, PING)).toBe(2);
    await app.press("id:heartbeat-answer");
    expect(app.accessibility(RESPONSE_TIME)?.name).toBe("Response time 42 ms");
    expect(app.count("id:heartbeat-live-no-answer")).toBe(0);
  });

  test("the fixture can background a completed ping and resume from a clean readout in either runtime", async () => {
    const app = await live();
    expect(app.accessibility("id:heartbeat-answer")?.role).toBe("button");
    await app.keyboard.press("tab");
    await app.keyboard.press("enter");
    expect(app.accessibility(RESPONSE_TIME)?.name).toBe("Response time 42 ms");
    await app.press("id:heartbeat-toggle-foreground");
    expect(app.accessibility(RESPONSE_TIME)).toBeNull();
    await app.wait(4_000);
    expect(probeCount(app, PING)).toBe(1);
    await app.press("id:heartbeat-toggle-foreground");
    expect(probeCount(app, PING)).toBe(2);
    await app.press("id:heartbeat-answer-slow");
    expect(app.accessibility("label:Response time 128 ms")?.name).toBe("Response time 128 ms");
    await app.wait(4_000);
    await app.press("id:heartbeat-fail");
    expect(app.texts()).toContain("No answer");
    expect(app.accessibility("label:Response time 128 ms")).toBeNull();
  });
});
