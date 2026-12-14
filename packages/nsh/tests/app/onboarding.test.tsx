import { expect, open, test } from "nsh/test";
import type { App } from "nsh/test";
import { z } from "zod";

const callList = z.array(z.string());

const calls = (app: App): string[] => callList.parse(JSON.parse(app.storage().calls ?? "[]"));
const count = (app: App, entry: string) => calls(app).filter((call) => call === entry).length;

const LOCAL_CONNECT = "connect:http://127.0.0.1:57123::oc_client_test";

const openOnboarding = (params: Record<string, string>) =>
  open("./onboarding-app.tsx", { platform: "macos", width: 1280, height: 800, host: { params } });

test("a found local server connects with its token and stays hidden", async () => {
  const app = await openOnboarding({});
  await app.waitUntil(() => count(app, "connected") === 1);
  expect(calls(app)).toEqual(["discover", LOCAL_CONNECT, "connected"]);
  expect(app.shows("id:onboarding-chooser")).toBe(false);
  expect(app.shows("id:onboarding-connected")).toBe(true);
});

test("an existing connection is announced without looking for a server", async () => {
  const app = await openOnboarding({ connected: "true" });
  await app.waitUntil(() => count(app, "connected") === 1);
  expect(calls(app)).toEqual(["connected"]);
  expect(app.shows("id:onboarding-chooser")).toBe(false);
});

test("without a local server the chooser shows, and Check now connects once the server answers", async () => {
  const app = await openOnboarding({ failures: "1" });
  await app.waitFor("id:onboarding-chooser");
  expect(app.shows("id:onboarding-chooser-check-now")).toBe(true);
  expect(calls(app)).toEqual(["discover"]);

  await app.press("id:onboarding-chooser-check-now");
  await app.waitUntil(() => count(app, "connected") === 1);
  expect(count(app, LOCAL_CONNECT)).toBe(1);
  expect(app.shows("id:onboarding-chooser")).toBe(false);
});

test("the chooser keeps polling for the local server", async () => {
  const app = await openOnboarding({ failures: "2" });
  await app.waitFor("id:onboarding-chooser");
  await app.waitUntil(() => count(app, "connected") === 1, { timeout: 15000 });
  expect(count(app, "discover")).toBe(3);
  expect(count(app, LOCAL_CONNECT)).toBe(1);
});

test("a connection made elsewhere hides the chooser without connecting again", async () => {
  const app = await openOnboarding({ failures: "100" });
  await app.waitFor("id:onboarding-chooser");
  await app.press("id:external-connect");
  await app.waitUntil(() => count(app, "connected") === 1);
  expect(calls(app).some((call) => call.startsWith("connect:"))).toBe(false);
  expect(app.shows("id:onboarding-chooser")).toBe(false);
});

test("a server that was asked for and never answered shows recovery, not an empty window", async () => {
  const app = await openOnboarding({ down: "true" });
  await app.waitFor("id:onboarding-recovery");
  expect(calls(app)).toEqual([]);
  expect(app.shows("id:onboarding-recovery-retry")).toBe(true);
  expect(app.shows("id:onboarding-recovery-local")).toBe(true);
  expect(app.shows("id:onboarding-recovery-remote")).toBe(false);
  expect(app.texts().join("\n")).toContain("http://10.0.0.9:3000/?token=***");
  expect(app.texts().join("\n")).not.toContain("secret");

  await app.press("id:onboarding-recovery-retry");
  await app.press("id:onboarding-recovery-local");
  await app.waitUntil(() => count(app, "use-local") === 1);
  expect(calls(app)).toEqual(["retry", "use-local"]);
});

test("a connection that fails while the chooser shows turns into recovery", async () => {
  const app = await openOnboarding({ failures: "100" });
  await app.waitFor("id:onboarding-chooser");
  await app.press("id:external-fail");
  await app.waitFor("id:onboarding-recovery");
  expect(app.shows("id:onboarding-chooser")).toBe(false);
  expect(count(app, "connected")).toBe(0);
});

test("the chooser shows the administrator's pinned OpenCode path from the policy", async () => {
  const app = await openOnboarding({ failures: "100", pinned: "true" });
  await app.waitFor("id:onboarding-chooser");
  await app.press("id:onboarding-chooser-advanced-summary");
  expect(app.value("id:onboarding-chooser-binary")).toBe("/opt/opencode/bin/opencode");
  expect(app.count("id:onboarding-chooser-apply")).toBe(0);
});
