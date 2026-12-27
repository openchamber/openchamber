import { describe, expect, open, test } from "nsh/test";
import type { App } from "nsh/test";

import { t } from "../../src/lib/i18n";
import { PROBE_KEY } from "../../harness/probe";
import { probeCount } from "../helpers/open-unit";

const SEND = "label:Send message";
const INPUT = "id:composer-input";
const LOST = "Failed to fetch: answer lost";

type Answer = (text: string, attempt: number) => Promise<void> | void;

const openComposer = async (answer: Answer, params: Record<string, string> = {}) => {
  const sent: string[] = [];
  const app = await open("./composer-context-app.tsx", {
    platform: "macos",
    width: 1280,
    height: 900,
    host: { params },
    modules: { "openchamber-native": { "Data.prompt": (_session: string, text: string) => {
      sent.push(text);
      return answer(text, sent.length);
    } } },
  });
  await app.waitFor("id:composer-form-footer");
  return { app, sent };
};

const send = async (app: App, text: string) => {
  await app.type(INPUT, text);
  await app.waitUntil(() => app.enabled(SEND));
  await app.press(SEND);
};

const probeCalls = (app: App): string[] => (app.storage()[PROBE_KEY] ?? "").split("\n").filter(Boolean);

const shows = (app: App, text: string) => app.texts().some((shown) => shown.includes(text));

describe("a message that fails to send", () => {
  test("shows at once, then leaves the transcript and returns to the composer with the server's reason; sending again delivers it", async () => {
    const { app, sent } = await openComposer(() => {});
    await app.press("id:hold-prompt");
    await send(app, "Please review");
    await app.waitUntil(() => shows(app, "pending Please review"));
    expect(app.value(INPUT)).toBe("");

    await app.press("id:refuse-prompt");
    await app.waitUntil(() => app.value(INPUT) === "Please review");
    expect(app.texts()).toContain("pending ");
    await app.waitUntil(() => shows(app, "The model is not allowed"));

    await app.waitUntil(() => app.enabled(SEND));
    await app.press(SEND);
    await app.waitUntil(() => sent.length === 1 && app.value(INPUT) === "");
    expect(sent).toEqual(["Please review"]);
  });

  test("returns under what was typed meanwhile", async () => {
    const { app } = await openComposer(() => {});
    await app.press("id:hold-prompt");
    await send(app, "First");
    await app.waitUntil(() => shows(app, "pending First"));
    await app.type(INPUT, "Typed since");
    await app.press("id:refuse-prompt");
    await app.waitUntil(() => app.value(INPUT) === "Typed since\n\nFirst");
  });

  test("returns to the field that sent it and leaves what another field of the same chat holds", async () => {
    const { app } = await openComposer(() => {}, { fields: "2" });
    const main = `id:composer-host >> ${INPUT}`;
    const other = `id:other-host >> ${INPUT}`;
    await app.type(other, "Written beside");
    await app.press("id:hold-prompt");
    await app.type(main, "First");
    await app.waitUntil(() => app.enabled(`id:composer-host >> ${SEND}`));
    await app.press(`id:composer-host >> ${SEND}`);
    await app.waitUntil(() => shows(app, "pending First"));
    await app.press("id:refuse-prompt");
    await app.waitUntil(() => app.value(main) === "First");
    expect(app.value(other)).toBe("Written beside");

    await app.press("id:hold-prompt");
    await app.waitUntil(() => app.enabled(`id:composer-host >> ${SEND}`));
    await app.press(`id:composer-host >> ${SEND}`);
    await app.waitUntil(() => shows(app, "pending First"));
    await app.type(other, "Written since");
    await app.press("id:refuse-prompt");
    await app.waitUntil(() => app.value(main) === "First");
    expect(app.value(other)).toBe("Written besideWritten since");
  });

  test("can fail twice and keeps one copy of its text", async () => {
    const { app, sent } = await openComposer(() => { throw new Error("refused"); });
    await send(app, "Again");
    await app.waitUntil(() => sent.length === 1 && app.value(INPUT) === "Again" && app.enabled(SEND));
    await app.press(SEND);
    await app.waitUntil(() => sent.length === 2 && app.value(INPUT) === "Again" && app.enabled(SEND));
  });

  test("is not failed when the server took it and only the answer was lost", async () => {
    const { app, sent } = await openComposer(() => { throw new Error(LOST); });
    const before = probeCount(app, "confirm:ses_1");
    await send(app, "Delivered");
    await app.waitUntil(() => probeCount(app, "confirm:ses_1") === before + 1);
    await app.waitUntil(() => !shows(app, "pending Delivered"));
    expect(app.value(INPUT)).toBe("");
    expect(sent).toEqual(["Delivered"]);
  });

  test("comes back without a message when the network dropped it and the server never got it", async () => {
    const { app } = await openComposer(() => { throw new Error("Failed to fetch"); });
    const before = probeCount(app, "confirm:ses_1");
    await send(app, "Dropped");
    await app.waitUntil(() => app.value(INPUT) === "Dropped");
    await app.waitUntil(() => probeCount(app, "confirm:ses_1") >= before + 3);
    expect(probeCount(app, "confirm:ses_1")).toBe(before + 3);
    expect(shows(app, "Failed to fetch")).toBe(false);
    expect(shows(app, t("chat.chatInput.toast.messageSendFailed"))).toBe(false);
  });

  test("never leaves while there is no connection, and comes back", async () => {
    const { app, sent } = await openComposer(() => {});
    await app.press("id:lose-connection");
    await send(app, "Offline");
    await app.waitUntil(() => app.value(INPUT) === "");
    await app.waitUntil(() => app.value(INPUT) === "Offline");
    expect(sent).toEqual([]);
    await app.press("id:restore-connection");
    await app.waitUntil(() => app.enabled(SEND));
    await app.press(SEND);
    await app.waitUntil(() => sent.length === 1);
  });

  test("brings its attachment back too, says so, and takes it along on the next try", async () => {
    const { app, sent } = await openComposer((_text, attempt) => { if (attempt === 1) throw new Error("Failed to fetch"); });
    await app.type(INPUT, "With a picture");
    await app.paste(INPUT, { files: ["tests/fixtures/shot.png"] });
    await app.waitUntil(() => app.value(INPUT)?.includes("[shot.png]") === true);
    const typed = app.value(INPUT);
    await app.waitUntil(() => app.enabled(SEND));
    await app.press(SEND);
    await app.waitUntil(() => sent.length === 1);
    await app.waitUntil(() => app.value(INPUT) === typed);
    await app.waitUntil(() => shows(app, t("chat.chatInput.toast.sendAttachmentsFailed")));

    await app.waitUntil(() => app.enabled(SEND));
    await app.press(SEND);
    await app.waitUntil(() => sent.length === 2 && app.value(INPUT) === "");
    expect(probeCalls(app).filter((call) => call.startsWith("file:")).map((call) => call.slice(0, "file:shot.png:data:image/png".length)))
      .toEqual(["file:shot.png:data:image/png", "file:shot.png:data:image/png"]);
  });

  test("that cannot reach the server is tried again until Stop gives it back", async () => {
    const { app, sent } = await openComposer(() => { throw new Error("Failed to fetch: not delivered"); });
    await send(app, "Keep trying");
    await app.waitUntil(() => sent.length === 2);
    expect(shows(app, "pending Keep trying")).toBe(true);
    expect(app.value(INPUT)).toBe("");
    await app.press("id:stop-sends");
    await app.waitUntil(() => app.value(INPUT) === "Keep trying");
    const tries = sent.length;
    await app.wait(2_500);
    expect(sent).toHaveLength(tries);
  });

  test("with a comment commits a staged revert before the comment, so the comment is not reverted with the rest", async () => {
    const { app, sent } = await openComposer(() => {}, { listed: "1" });
    await app.press("id:stage-revert");
    await app.press("id:add-comment");
    await send(app, "Another way");
    await app.waitUntil(() => sent.length === 1);
    expect(probeCalls(app).filter((call) => /^(commit-revert|note):/.test(call))).toEqual(["commit-revert:ses_1", "note:ses_1:comment"]);
  });

  test("stays in the composer while its session's folder is gone, under a row that says so", async () => {
    const { app, sent } = await openComposer(() => {}, { folder: "missing" });
    await app.waitFor("id:composer-folder-missing");
    await send(app, "Into nowhere");
    await app.wait(300);
    expect(sent).toEqual([]);
    expect(app.value(INPUT)).toBe("Into nowhere");

    await app.press("id:bring-folder-back");
    await app.waitUntil(() => app.count("id:composer-folder-missing") === 0);
    await app.press(SEND);
    await app.waitUntil(() => sent.length === 1 && app.value(INPUT) === "");
  });
});
