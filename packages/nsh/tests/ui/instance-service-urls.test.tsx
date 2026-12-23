import { describe, expect, test } from "nsh/test";

import { instanceServiceUrlsStates } from "../../src/ui/instance-service-urls.states";
import interactions from "../../units/instance-service-urls/interactions.json";
import reactDark from "../../units/instance-service-urls/react.dark.layout.json";
import reactLight from "../../units/instance-service-urls/react.light.layout.json";
import { openUnit, probeCount } from "../helpers/open-unit";
import { expectReferenceBoxes } from "../helpers/react-reference";

const unit = "instance-service-urls";
const application = { key: "application", url: "http://localhost:3210/", title: "Application" };
const tunnel = { key: "tunnel", url: "https://tunnel.example/", title: "Tunnel" };
const services = [application, tunnel];

describe("InstanceServiceUrls", () => {
  for (const [scheme, react] of [["light", reactLight], ["dark", reactDark]] as const) {
    test(`every state is drawn where React draws one, with React's height and fill, ${scheme}`, async () => {
      const app = await openUnit(unit, { colorScheme: scheme });
      const referenceIDs: string[] = react.nodes.map((node: { testID: string }) => node.testID);
      for (const { id, props } of instanceServiceUrlsStates) {
        expect(referenceIDs).toContain(`${id}-frame`);
        const hasApplication = props.info?.port != null;
        const hasTunnel = Boolean(props.info?.tunnelUrl);
        for (const [testID, expected] of [
          [id, hasApplication || hasTunnel],
          [`${id}-application`, hasApplication],
          [`${id}-tunnel`, hasTunnel],
        ] as const) {
          expect(referenceIDs.includes(testID)).toBe(expected);
          expect(app.count(`id:${testID}`)).toBe(expected ? 1 : 0);
        }
      }
      expectReferenceBoxes(app, react);
      const texts = app.texts();
      expect(texts).toContain("Instance URLs");
      expect(texts).toContain("عناوين URL للنسخة");
      for (const node of react.nodes) if (node.text) expect(texts).toContain(node.text);
    });
  }

  test("names each enabled button with its full URL and opens that exact URL once per press", async () => {
    const app = await openUnit(unit);
    for (const { id, props } of instanceServiceUrlsStates) {
      for (const service of services) {
        const url = service === application
          ? props.info?.port == null ? null : application.url
          : props.info?.tunnelUrl;
        const control = `id:${id}-${service.key}`;
        if (!url) {
          expect(app.count(control)).toBe(0);
          continue;
        }
        expect(app.accessibility(control)).toMatchObject({
          role: "button", name: url, description: service.title, disabled: false,
        });
        await app.press(control);
        expect(probeCount(app, `${id}:${url}`)).toBe(1);
      }
    }

    await expect(app.press(`id:${unit}-empty-application`)).rejects.toMatchObject({ code: "ERR_NSH_TEST_NOT_FOUND" });
    expect(probeCount(app, `${unit}-empty:${application.url}`)).toBe(0);
  });

  for (const scenario of interactions) {
    test(scenario.id, async () => {
      const app = await openUnit(unit);
      const service = scenario.id.startsWith(`${unit}-application-`) ? application : tunnel;
      const target = `id:${scenario.from}-${service.key}`;
      const other = service === application ? tunnel : application;
      const rests = reactLight.nodes.find((node: { testID: string | null }) => `id:${node.testID}` === target)?.background;
      expect(app.viewStyle(target)?.backgroundColor ?? null).toBe(rests);
      const span = `${target}-url >> text:${service.url}`;
      const color = app.spanStyle(span).color;
      for (const step of scenario.steps) {
        if ("press" in step) await app.press(`id:${step.press}`);
        else if ("hover" in step) await app.hover(`id:${step.hover}`);
        else await app.keyboard.press(step.key.toLowerCase());
      }

      const last = scenario.steps[scenario.steps.length - 1];
      const opens = "press" in last || ("key" in last && (last.key === "Enter" || last.key === "Space"));
      expect(probeCount(app, `${scenario.from}:${service.url}`)).toBe(opens ? 1 : 0);
      expect(probeCount(app, `${scenario.from}:${other.url}`)).toBe(0);
      if ("hover" in last) {
        await app.waitUntil(() => app.texts().includes(service.title));
        expect(app.spanStyle(span).color).not.toBe(color);
        expect(app.viewStyle(target)?.backgroundColor ?? null).toBe(rests);
      }
      if ("key" in last && last.key === "Tab") {
        expect(app.viewStyle(target)?.backgroundColor ?? null).not.toBe(rests);
        expect(app.viewStyle(`id:${scenario.from}-${other.key}`)?.backgroundColor ?? null).toBe(rests);
      }
      if ("press" in last) expect(app.viewStyle(target)?.backgroundColor ?? null).toBe(rests);
    });
  }
});
