import { expect, open, test } from "nsh/test";

const line = (texts: string[], prefix: string) => texts.find((text) => text.startsWith(prefix)) ?? "";

const openSidebar = async (options?: Parameters<typeof open>[1]) => {
  const app = await open("./sidebar-app.tsx", options);
  await app.waitFor("id:seed");
  return app;
};

test("the sidebar reads the projects store: no projects asks to add one, projects replace that with their headers", async () => {
  const app = await openSidebar();
  await app.waitFor("id:sb-empty-projects");
  await app.press("id:sb-add-project");
  expect(line(app.texts(), "log:")).toContain("host:add-project");
  await app.press("id:seed");
  await app.waitFor("text:Alpha");
  await app.waitFor("text:Beta");
});

test("in the desktop app the sidebar has the server menu, and its two-press shortcut opens and closes it", async () => {
  const app = await openSidebar({ platform: "macos", width: 1000, height: 1400, host: { params: { desktop: true } } });
  await app.waitFor("id:sb-servers");
  expect(app.count("id:sb-servers-hosts")).toBe(0);
  for (const shown of [1, 0]) {
    await app.keyboard.press("mod+k");
    await app.keyboard.press("i");
    await app.waitUntil(() => app.count("id:sb-servers-hosts") === shown);
  }
});

test("each project loads its sessions, Git, archived sessions once, and the OpenCode project list loads once", async () => {
  const app = await openSidebar();
  await app.press("id:seed");
  await app.waitFor("text:Alpha");
  const log = line(app.texts(), "log:");
  for (const kind of ["sessions", "git", "archived"]) {
    expect(log.split(`load:${kind}:/work/alpha|`).length).toBe(2);
    expect(log).toContain(`load:${kind}:/work/beta`);
  }
  expect(log.split("load:opencode-projects").length).toBe(2);
});

test("seeded native lists show each project's root sessions; btw sessions stay out, a folder outside every project is checked", async () => {
  const app = await openSidebar();
  await app.press("id:seed");
  await app.press("id:seed-sessions");
  await app.waitFor("text:Alpha root");
  await app.waitFor("text:Beta first");
  expect(app.texts()).not.toContain("Alpha aside");
  expect(app.texts()).not.toContain("Alpha child");
  expect(app.texts()).not.toContain("Alpha review");
  expect(line(app.texts(), "log:")).toContain("check:/elsewhere/gone");
});

test("a parent's subagent and review sessions nest under it and load as children when it expands", async () => {
  const app = await openSidebar();
  await app.press("id:seed");
  await app.press("id:seed-sessions");
  await app.waitFor("text:Alpha root");
  await app.press("label:Expand subsessions");
  await app.waitFor("text:Alpha child");
  await app.waitFor("text:Alpha review");
  expect(line(app.texts(), "log:")).toContain("load:children:a1");
});

test("a root the server marks as a parent shows its chevron before its children load, and expanding loads them", async () => {
  const app = await openSidebar();
  await app.press("id:seed");
  await app.press("id:seed-lazy");
  await app.waitFor("text:Beta first");
  expect(app.texts()).not.toContain("Beta child");
  await app.press("label:Expand subsessions");
  await app.waitFor("text:Beta child");
  expect(line(app.texts(), "log:")).toContain("load:children:b1");
});

test("a folded parent shows that its unloaded subagent waits for permission, until the answer", async () => {
  const badge = "label:Permission required. Opens the session that asks";
  const app = await openSidebar();
  await app.press("id:seed");
  await app.press("id:seed-lazy");
  await app.waitFor("text:Beta first");
  expect(app.count(badge)).toBe(0);
  await app.press("id:subagent-asks");
  await app.waitFor(badge);
  expect(app.texts()).not.toContain("Beta child");
  await app.press("id:subagent-answered");
  await app.waitUntil(() => app.count(badge) === 0);
});

test("a worktree group starts folded, as React's work groups do, and opens on its chevron", async () => {
  const app = await openSidebar();
  await app.press("id:seed");
  await app.press("id:seed-git");
  await app.press("id:seed-sessions");
  await app.waitFor("text:Alpha root");
  const named = () => app.texts().filter((text) => text === "Worktree task").length;
  expect(named()).toBe(1);
  await app.press("label:Expand feature");
  await app.waitUntil(() => named() === 2);
  await app.press("label:Collapse feature");
  await app.waitUntil(() => named() === 1);
});

test("a discovered sibling checkout loads its own sessions and puts its tracked task in In work", async () => {
  const app = await openSidebar({ host: { params: { worktreeInWork: true } } });
  await app.press("id:seed");
  expect(line(app.texts(), "log:")).not.toContain("load:sessions:/work/alpha-wt");
  await app.press("id:seed-git");
  await app.waitFor("text:In work");
  await app.waitFor("label:Open parity-checkout");
  const task = app.layout("label:Open parity-checkout");
  const work = app.layout("text:In work");
  const projects = app.layout("text:Projects");
  if (!task || !work || !projects) throw new Error("Missing worktree row or sidebar heading");
  expect(task.y).toBeGreaterThan(work.y);
  expect(task.y).toBeLessThan(projects.y);
  const log = line(app.texts(), "log:");
  expect(log.split("load:sessions:/work/alpha-wt").length).toBe(2);
  expect(log.split("load:archived:/work/alpha-wt").length).toBe(2);
  expect(log).not.toContain("load:git:/work/alpha-wt");
  await app.waitFor("text:archives:Archived worktree task");
});

test("Customize sections opens a full panel beside the sidebar header with a reachable New section button", async () => {
  const app = await openSidebar({ platform: "macos", width: 1000, height: 850, host: { params: { tallSections: true } } });
  await app.press("id:seed");
  await app.press("id:sb-header-customize");
  const dialog = "role:dialog[Sidebar sections]";
  await app.waitFor(dialog);
  const panel = app.layout(dialog);
  const header = app.layout("id:sb-header");
  if (!panel || !header) throw new Error("Missing sections panel or sidebar header");
  expect(panel.x).toBeGreaterThanOrEqual(header.x + header.width);
  expect(panel.width).toBe(416);
  expect(panel.height).toBe(640);
  await app.setViewport(435, 600);
  await app.waitUntil(() => app.layout(dialog)?.width === 435 - 32);
  expect(app.layout(dialog)?.height).toBe(600 - 64);
  await app.setViewport(1000, 850);
  await app.waitUntil(() => app.layout(dialog)?.width === 416);
  await app.press("role:button[New section]");
  await app.press("role:menuitem[Waiting on me]");
  await app.waitFor("role:button[Create]");
});

test("pressing Customize sections in the top bar closes its open panel, also after the window changes size", async () => {
  const app = await openSidebar({ platform: "macos", width: 1000, height: 850, host: { params: { topBar: true } } });
  await app.press("id:seed");
  const trigger = "id:sb-header-customize";
  const dialog = "role:dialog[Sidebar sections]";
  await app.press(trigger);
  await app.waitFor(dialog);
  await app.press(trigger);
  expect(app.count(dialog)).toBe(0);
  await app.press(trigger);
  await app.waitFor(dialog);
  const wide = app.layout(trigger)?.x ?? 0;
  await app.setViewport(700, 850);
  await app.waitUntil(() => (app.layout(trigger)?.x ?? wide) < wide);
  await app.waitFor(dialog);
  await app.press(trigger);
  expect(app.count(dialog)).toBe(0);
  await app.press(trigger);
  await app.waitFor(dialog);
  await app.press("id:sb-header-display");
  expect(app.count(dialog)).toBe(0);
  await app.waitFor("id:sb-header-select-sessions");
});

test("pressing a session row selects it in the session store and tells the host", async () => {
  const app = await openSidebar();
  await app.press("id:seed");
  await app.press("id:seed-sessions");
  await app.waitFor("text:Beta first");
  await app.press("text:Beta first");
  expect(line(app.texts(), "log:")).toContain("store:select:b1|host:select:b1");
});

test("a project's new session opens a draft for that project and its folder, as React's header does", async () => {
  const app = await openSidebar();
  await app.press("id:seed");
  await app.waitFor("text:Alpha");
  await app.press("label:New session >> nth=0");
  expect(line(app.texts(), "log:")).toContain("store:draft:p1:false|host:new:p1:/work/alpha");
});

test("Settings in the footer opens the settings dialog through the UI store", async () => {
  const app = await openSidebar({ height: 1400 });
  expect(app.texts()).toContain("settings:closed");
  await app.press("id:sb-footer-settings");
  await app.waitFor("text:settings:open");
});

test("the actions call the stores React's sidebar calls, then tell the host", async () => {
  const app = await openSidebar();
  await app.press("id:seed");
  await app.press("id:draft");
  expect(line(app.texts(), "log:")).toContain("store:close-surfaces|store:draft:p2:false|host:new:p2:-");
  await app.press("id:switch");
  expect(line(app.texts(), "log:")).toContain("store:active:p2|host:project:p2:/work/beta");
  await app.press("id:save");
  expect(line(app.texts(), "log:")).toContain("store:meta:p1:Renamed:null");
  await app.press("id:worktree");
  expect(line(app.texts(), "log:")).toContain("store:draft:p1:true|host:new:p1:/work/alpha-wt");
  await app.press("id:worktrees-page");
  expect(line(app.texts(), "log:")).toContain("store:worktrees:p1");
  await app.press("id:remove");
  expect(line(app.texts(), "log:")).toContain("store:remove:p2");
});

test("the last session per project is read and written under React's storage key", async () => {
  const app = await openSidebar();
  expect(app.texts()).toContain("restored:p1=s1");
  await app.press("id:persist");
  await app.waitFor('text:stored:{"p2":"s9"}');
});

test("a live project whose sessions load only once the server is open still lists its row and sessions", async () => {
  const app = await openSidebar();
  await app.press("id:disconnect");
  await app.press("id:seed-relay");
  await app.waitFor("text:relay-desk");
  expect(line(app.texts(), "log:")).not.toContain("load:sessions:");
  await app.press("id:connect");
  await app.waitFor("text:Keyboard shortcut for the switcher");
  await app.waitFor("text:Retry fires after the token refresh");
  expect(line(app.texts(), "log:").split("load:sessions:/work/ui-shots/project").length).toBe(2);
});

test("a project lists as many sessions as the Settings batch size asks before Show more, as React's does", async () => {
  const app = await openSidebar();
  await app.press("id:seed");
  await app.press("id:seed-many");
  await app.waitFor("text:Beta fourth");
  expect(app.texts()).not.toContain("Show more");
  await app.press("id:batch-3");
  await app.waitFor("text:Show more");
  expect(app.texts()).toContain("Beta third");
  expect(app.texts()).not.toContain("Beta fourth");
});

test("a found update adds the footer button, which opens the dialog and starts the download", async () => {
  const app = await openSidebar({ height: 1400 });
  expect(app.count("id:sb-footer-update")).toBe(0);
  await app.press("id:offer-update");
  await app.waitFor("id:sb-footer-update");
  await app.press("id:sb-footer-update");
  await app.waitFor("id:update-dialog");
  expect(app.texts().join("\n")).toContain("2.4.0");
  await app.keyboard.press("escape");
  await app.waitUntil(() => app.count("id:update-dialog") === 0);
  await app.press("id:sb-footer-update");
  await app.waitFor("id:update-dialog");
  await app.press("id:update-download");
  await app.waitUntil(() => line(app.texts(), "log:").includes("update:download"));
});
