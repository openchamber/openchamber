import { expect, test } from "nsh/test";

import reactDark from "../../units/session-project-icon/react.dark.layout.json";
import reactLight from "../../units/session-project-icon/react.light.layout.json";
import { headless, openUnit } from "../helpers/open-unit";
import { expectReferenceBoxes } from "../helpers/react-reference";

const unit = "session-project-icon";
/** The engine names an inline image by a digest of its bytes, here the one zero byte of the "failed" state. */
const failedProjectImage = `data:image/png;nsh-key=${crypto.createHash("sha256").update(Uint8Array.of(0)).digest("hex").slice(0, 32)}`;

test("one mounted icon follows the host mark, including a newly identified checkout", async () => {
  const app = await openUnit(unit, {}, { mode: "live" });
  const next = () => app.press("id:next");
  expect(app.shows("id:live-chat-4")).toBe(true);
  for (const glyph of ["server", "code-box", "folder", "palette"]) {
    await next();
    expect(app.shows(`id:live-${glyph}`)).toBe(true);
    expect(app.count("id:live-photo")).toBe(0);
  }
  await next();
  expect(app.count("id:live-folder")).toBe(1);
  expect(app.shows("id:live-photo")).toBe(true);
  if (!headless(app)) {
    await app.waitUntil(() => app.viewStyle("id:live-folder")?.opacity === 0);
  }
  await next();
  if (headless(app)) await app.failImages(failedProjectImage);
  await app.waitUntil(() => app.count("id:live-photo") === 0);
  expect(app.viewStyle("id:live-camera")?.effectiveOpacity).toBe(1);
  await next();
  expect(app.count("id:live")).toBe(0);
  await next();
  expect(app.shows("id:live-chat-4")).toBe(true);
});

for (const [scheme, reference] of [["light", reactLight], ["dark", reactDark]] as const) {
  test(`matches the frozen row and all visible icon bounds in ${scheme}`, async () => {
    const app = await openUnit(unit, { colorScheme: scheme });
    if (headless(app)) await app.failImages(failedProjectImage);
    await app.waitUntil(() => app.count(`id:${unit}-failed-photo`) === 0);
    expectReferenceBoxes(app, reference);
    const root = app.layout("id:fixture")!;
    expect([root.width, root.height]).toEqual([reference.root.width, reference.root.height]);
    for (const { testID, bounds } of reference.nodes) {
      const { x, y, width, height } = app.layout(`id:${testID}`)!;
      expect({ x: x - root.x, y: y - root.y, width, height }).toEqual(bounds);
    }
    expect(app.count(`id:${unit}-chat`)).toBe(0);
    expect(app.count(`id:${unit}-no-directory`)).toBe(0);
    expect(app.viewStyle(`id:${unit}-failed-camera`)?.effectiveOpacity).toBe(1);
  });
}
