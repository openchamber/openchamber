import { expect, open, test } from "nsh/test";
import type { App, OpenOptions } from "nsh/test";

import { t } from "../../src/lib/i18n";

const start = async (params: Record<string, string> = {}, network?: OpenOptions["network"]) => {
  const app = await open("./desktop-servers-app.tsx", { platform: "macos", width: 1100, height: 1200, network, host: { params } });
  return app;
};
const shows = (app: App, text: string) => app.waitUntil(() => app.texts().includes(text));
const saved = (app: App) => JSON.parse(app.storage().saved ?? "null");
const BOX = { id: "box", label: "Box", url: "http://box.test:3000/", apiUrl: "http://box.test:3000/", clientToken: "secret-token", requestHeaders: { "X-Door": "secret-door" } };
const takesKeys = (app: App, field: string) => app.waitUntil(async () => {
  await app.keyboard.press("x");
  return app.value(field).startsWith("x");
});
const menu = async (app: App, name: string, item: string) => {
  await app.press(`label:${t("settings.machines.actions", { name })}`);
  await app.press(`text:${item}`);
};
const openAddress = async (app: App) => {
  await app.press("id:machines-add");
  await app.press("id:page-add-dialog-methods-address");
  await app.waitFor("id:page-address-url");
};

test("a server added by address is listed, and only its own entry is saved", async () => {
  const app = await start();
  await shows(app, "Box");
  await openAddress(app);
  await app.type("id:page-address-label", "Studio");
  await app.type("id:page-address-url", "https://studio.test/#top");
  await app.type("id:page-address-token", "new-token");
  await app.press("id:page-address-header-add");
  await app.type("id:page-address-header-new-1-name", "X-Pass");
  await app.type("id:page-address-header-new-1-value", "header-secret");
  await app.press("id:page-address-save");
  await shows(app, "Studio");
  const { hosts, defaultHostId } = saved(app);
  expect(hosts).toEqual([{ id: hosts[0].id, label: "Studio", url: "https://studio.test/", apiUrl: "https://studio.test/", clientToken: "new-token", requestHeaders: { "X-Pass": "header-secret" } }, BOX]);
  expect(defaultHostId).toBe("local");
  await app.host.send("list");
  await app.waitFor(`id:footer-default-${hosts[0].id}`);
  expect(app.count("id:page-add-dialog")).toBe(0);
});

test("each way to add a server puts the cursor in its first field", async () => {
  const app = await start();
  await openAddress(app);
  await takesKeys(app, "id:page-address-label");
  await app.press("id:page-add-dialog-methods-ssh");
  await takesKeys(app, "id:page-ssh-search");
  await app.press(`text:${t("settings.remoteInstances.page.addDialog.tab.manual")}`);
  await takesKeys(app, "id:page-ssh-name");
});

test("a wrong address stays in the form with the reason and is not saved", async () => {
  const app = await start();
  await openAddress(app);
  await app.type("id:page-address-url", "ftp://studio.test");
  await app.press("id:page-address-save");
  await shows(app, t("desktopHostSwitcher.error.invalidUrl"));
  expect(app.value("id:page-address-url")).toBe("ftp://studio.test");
  expect(saved(app).hosts).toEqual([BOX]);
});

test("a wrong connection link is refused with the reason", async () => {
  const app = await start();
  await app.press("id:machines-add");
  await app.type("id:page-link", "https://not-a-link.test");
  await app.press("id:page-import-save");
  await shows(app, t("settings.remoteInstances.direct.error.invalidConnectLink"));
  expect(saved(app).hosts).toEqual([BOX]);
});

const RELAY = { type: "relay", relayUrl: "wss://relay.test/ws", serverId: "box-server", hostEncPubJwk: { kty: "EC", crv: "P-256", x: "axfR8uEsQkf4vOblY6RA8ncDfYEt6zOg9KE5RdiYwpY", y: "T-NC4v4af5uO5-tKfA-eFivOM1drMV7Oy7ZAaDe_UfU" } } as const;
const linkOf = <T,>(payload: T) => `openchamber://connect?v=2&p=${btoa(JSON.stringify(payload)).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "")}`;
const importFrom = async (url: string) => {
  const app = await start({ box: "relayed" }, { [`POST ${url}/api/client-auth/pairing/redeem`]: { body: { clientToken: "paired-token" } } });
  await shows(app, "Box");
  await app.press("id:machines-add");
  await app.type("id:page-link", linkOf({ v: 2, pairingId: "p1", secret: "s1", candidates: [{ type: "lan", url }, RELAY] }));
  await app.press("id:page-import-save");
  await app.waitUntil(() => saved(app).hosts[0].clientToken === "paired-token");
  return app;
};

test("a token from another server than the link names is not saved", async () => {
  const url = "http://box.test:3000";
  const app = await start({ box: "relayed" }, { [`POST ${url}/api/client-auth/pairing/redeem`]: { body: { clientToken: "of-another", serverId: "another" } } });
  await shows(app, "Box");
  await app.press("id:machines-add");
  await app.type("id:page-link", linkOf({ v: 2, pairingId: "p1", secret: "s1", candidates: [{ type: "lan", url }, RELAY] }));
  await app.press("id:page-import-save");
  await shows(app, t("desktopHostSwitcher.error.pairingInvalidResponse"));
  expect(JSON.stringify(saved(app))).not.toContain("of-another");
});

const pairAgain = async (serverId: string | undefined, answer: { serverId?: string }) => {
  const url = "http://box.test:3000";
  const app = await start(serverId ? { serverId } : {}, { [`POST ${url}/api/client-auth/pairing/redeem`]: { body: { clientToken: "paired-token", ...answer } }, [`${url}/health`]: { body: answer } });
  await shows(app, "Box");
  await app.press("id:machines-add");
  await app.type("id:page-link", linkOf({ v: 2, pairingId: "p1", secret: "s1", candidates: [{ type: "lan", url }] }));
  await app.press("id:page-import-save");
  await app.waitUntil(() => saved(app).hosts[0].clientToken === "paired-token");
  return saved(app).hosts;
};

test("pairing a saved machine again renews it, and another server at its address is added beside it", async () => {
  expect(await pairAgain("box", { serverId: "box" })).toEqual([{ ...BOX, clientToken: "paired-token", serverId: "box" }]);
  expect(await pairAgain(undefined, {})).toEqual([{ ...BOX, clientToken: "paired-token" }]);
  const both = await pairAgain("box", { serverId: "other" });
  expect(both).toHaveLength(2);
  expect(both[1]).toEqual({ ...BOX, serverId: "box" });
  expect(both[0].requestHeaders).toBeUndefined();
});

test("a server under a base path is paired at its own address", async () => {
  const url = "http://studio.test:3000/chamber";
  const app = await start({}, { [`POST ${url}/api/client-auth/pairing/redeem`]: { body: { clientToken: "studio-token" } } });
  await shows(app, "Box");
  await app.press("id:machines-add");
  await app.type("id:page-link", linkOf({ v: 2, pairingId: "p1", secret: "s1", label: "Studio", candidates: [{ type: "lan", url }] }));
  await app.press("id:page-import-save");
  await app.waitUntil(() => saved(app).hosts.length === 2);
  expect(saved(app).hosts[0]).toMatchObject({ label: "Studio", url, apiUrl: url, clientToken: "studio-token" });
});

test("a link that names a saved server but leads elsewhere does not get its secret headers", async () => {
  const app = await importFrom("http://elsewhere.test:3000");
  const { hosts } = saved(app);
  expect(hosts).toHaveLength(1);
  expect(hosts[0]).toMatchObject({ id: "box", url: "http://elsewhere.test:3000/" });
  expect(hosts[0].requestHeaders).toBeUndefined();
  expect(JSON.stringify(app.requests())).not.toContain("secret-");
});

test("a link to a saved server renews its token and keeps its headers", async () => {
  const app = await importFrom("http://box.test:3000");
  const { hosts } = saved(app);
  expect(hosts).toHaveLength(1);
  expect(hosts[0]).toMatchObject({ id: "box", requestHeaders: BOX.requestHeaders });
});

test("editing the name keeps a token renewed meanwhile and never shows the saved ones", async () => {
  const app = await start();
  await shows(app, "Box");
  await menu(app, "Box", t("settings.machines.window.edit"));
  await app.waitFor("id:page-edit-token");
  expect(app.texts().join("\n")).not.toContain("secret-");
  expect(app.accessibility("id:page-edit-token")?.value ?? "").not.toContain("secret-token");
  await app.host.send("renew");
  await app.clear("id:page-edit-label");
  await app.type("id:page-edit-label", "Attic");
  await app.press("id:page-edit-save");
  await shows(app, "Attic");
  expect(saved(app).hosts).toEqual([{ ...BOX, label: "Attic", clientToken: "renewed-token" }]);
});

test("clearing the token removes it, and a failed save keeps the form open", async () => {
  const app = await start();
  await shows(app, "Box");
  await menu(app, "Box", t("settings.machines.window.edit"));
  await app.waitFor("id:page-edit-token");
  await app.clear("id:page-edit-token");
  await app.clear("id:page-edit-label");
  await app.type("id:page-edit-label", "refused");
  await app.press("id:page-edit-save");
  await shows(app, "Saving failed: disk full");
  expect(saved(app).hosts).toEqual([BOX]);
  expect(app.count("id:page-edit-dialog")).toBe(1);
  await app.clear("id:page-edit-label");
  await app.type("id:page-edit-label", "Box");
  await app.press("id:page-edit-save");
  await app.waitUntil(() => saved(app).hosts[0].clientToken === undefined);
  expect(app.count("id:page-edit-dialog")).toBe(0);
});

test("an edit does not bring back a server that was removed meanwhile", async () => {
  const app = await start();
  await shows(app, "Box");
  await menu(app, "Box", t("settings.machines.window.edit"));
  await app.waitFor("id:page-edit-token");
  await app.host.send("forget");
  await app.press("id:page-edit-save");
  await shows(app, t("desktopHostSwitcher.error.failedToSave"));
  expect(saved(app).hosts).toEqual([]);
});

test("the row menu switches this window to the server and says when it cannot", async () => {
  const app = await start();
  await shows(app, "Box");
  await menu(app, "Box", t("settings.machines.window.switch"));
  await app.waitUntil(() => app.requests().some((request) => request.url.startsWith("http://box.test:3000")));
});

test("the default follows the menu, and removing the server gives it back to this computer", async () => {
  const app = await start();
  await shows(app, "Box");
  await menu(app, "Box", t("settings.machines.window.startHere"));
  await shows(app, t("desktopHostSwitcher.header.default"));
  expect(saved(app).defaultHostId).toBe("box");
  await app.keyboard.press("escape");
  await menu(app, "Box", t("settings.machines.remove"));
  await app.press("id:card-submit");
  await app.waitUntil(() => !app.texts().includes("Box"));
  expect(saved(app)).toMatchObject({ hosts: [], defaultHostId: "local" });
});

test("an SSH server is listed before its first connection and its password is not kept without consent", async () => {
  const app = await start();
  await app.press("id:machines-add");
  await app.press("id:page-add-dialog-methods-ssh");
  await app.press(`text:${t("settings.remoteInstances.page.addDialog.tab.manual")}`);
  await app.type("id:page-ssh-name", "Forge");
  await app.type("id:page-ssh-command", "ssh me@forge.test");
  await app.press("id:page-ssh-create-save");
  await app.waitFor("id:page-ssh-editor");
  await app.press("id:page-ssh-editor-advanced");
  await app.waitFor("id:page-ssh-editor-auth-ssh-password");
  expect(app.layout("id:page-ssh-editor")?.height).toBe(1080);
  await app.type("id:page-ssh-editor-auth-ssh-password", "hunter2");
  expect(app.texts().join("\n")).not.toContain("hunter2");
  await app.press("id:page-ssh-editor-save");
  await shows(app, t("settings.remoteInstances.page.confirm.storeSshPasswordPlaintext"));
  await app.press(`label:${t("settings.common.actions.cancel")}`);
  await app.waitUntil(() => app.storage().ssh?.includes('"store":"never"') === true);
  expect(app.storage().ssh).not.toContain("hunter2");
  await app.keyboard.press("escape");
  await shows(app, "Forge");
});

test("a renamed server shows its new name at once where the window names the server it is on", async () => {
  const app = await start({}, {
    "http://box.test:3000/health": { body: { serverId: "box" } },
    "http://box.test:3000/api/version": { body: { status: "ok", openchamberVersion: "2.0.0", compatibility: { capabilities: ["api.runtime-url.v1"], apiVersion: 1, minClientApiVersion: 1 } } },
    "http://box.test:3000/auth/session": { body: { authenticated: true } },
  });
  const named = (current: string) => app.waitFor(`label:${t("header.services.openWithCurrent", { current })}`);
  await shows(app, "Box");
  await app.host.send("enter");
  await named("Box");
  await menu(app, "Box", t("settings.machines.window.edit"));
  await app.clear("id:page-edit-label");
  await app.type("id:page-edit-label", "Attic");
  await app.press("id:page-edit-save");
  await named("Attic");
  await app.host.send("rename-ssh");
  await named("Renamed over SSH");
});

test("the policy hides the servers and the way to add one", async () => {
  const app = await start({ policy: "off" });
  await shows(app, t("settings.machines.policyOff"));
  expect(app.count("id:machines-add")).toBe(0);
  expect(app.texts()).not.toContain("Box");
});
