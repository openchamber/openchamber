import { describe, expect, open as openApp, test } from "nsh/test";
import type { MenuItem } from "nsh/desktop";
import type { App, OpenOptions } from "nsh/test";

import { DESKTOP_LOG, type DesktopLogEntry } from "../../harness/desktop/DesktopHarness";
import type { DesktopArgs } from "../../src/desktop";
import { leadsTo, linkRuntimeKey, linksFromLaunchArgs, parseDeepLink, sessionDeepLinkTarget, sessionLinkForNotification, setDeepLinkScheme } from "../../src/desktop/links";
import { applicationMenu } from "../../src/desktop/menu";
import { trayMenu, trayTooltip, type TrayAction } from "../../src/desktop/tray";

type Result = Extract<DesktopLogEntry, { kind: "result" }>;
type Dispatch = Extract<DesktopLogEntry, { kind: "dispatch" }>;

// SAFETY: the harness writes this key as JSON of DesktopLogEntry values.
const entries = (app: App): DesktopLogEntry[] => JSON.parse(app.storage()[DESKTOP_LOG] ?? "[]") as DesktopLogEntry[];
const dispatched = (app: App, event: string): Dispatch[] =>
  entries(app).filter((entry): entry is Dispatch => entry.kind === "dispatch" && entry.event === event);

function open(options: Omit<OpenOptions, "host"> = {}, params: Record<string, string> = {}): Promise<App> {
  return openApp("../../harness/desktop/DesktopHarness.tsx", {
    platform: "macos",
    width: 1280,
    height: 800,
    ...options,
    host: { params },
  });
}

let calls = 0;

async function invoke(app: App, command: string, args: DesktopArgs = {}, window = "main", empty?: string): Promise<Result> {
  calls += 1;
  const id = `call-${calls}`;
  await app.host.send("desktop.invoke", { id, window, command, args, empty });
  await app.waitUntil(() => entries(app).some((entry) => entry.kind === "result" && entry.id === id));
  const result = entries(app).find((entry): entry is Result => entry.kind === "result" && entry.id === id);
  if (!result) throw new Error(`no answer to ${command}`);
  return result;
}

describe("desktop bridge: windows", () => {
  test("maximize, restore and minimize act on the window and tell the UI", async () => {
    const app = await open();
    await app.waitFor("id:desktop-main");
    expect(await invoke(app, "desktop_toggle_current_window_maximized")).toMatchObject({ value: { maximized: true } });
    expect(app.window("main").state()?.mode).toBe("maximized");
    expect(await invoke(app, "desktop_get_current_window_state")).toMatchObject({ ok: true, value: { maximized: true, visible: true } });
    expect(dispatched(app, "openchamber:window-maximized-changed").map((entry) => entry.detail)).toEqual([{ maximized: true }]);

    expect(await invoke(app, "desktop_toggle_current_window_maximized")).toMatchObject({ ok: true, value: { maximized: false } });
    expect(app.window("main").state()?.mode).toBe("normal");

    await invoke(app, "desktop_minimize_current_window");
    expect(app.window("main").state()?.minimized).toBe(true);
    expect(dispatched(app, "openchamber:window-visibility").at(-1)?.detail).toBe(false);
  });

  test("a project on an SSH machine opens in an editor only from the window on that machine", async () => {
    const app = await open();
    await app.waitFor("id:desktop-main");
    const ask = (runtimeKey: string) => invoke(app, "desktop_open_in_app_over_ssh", { projectPath: "/srv/app", appId: "zed", runtimeKey });
    const refused = { ok: true, value: { opened: false, reason: "instance-changed" } };
    await invoke(app, "desktop_set_window_runtime_key", { runtimeKey: "host:box" });
    expect(await ask("host:box")).toMatchObject(refused);
    expect(await ask("host:other")).toMatchObject(refused);
    expect(app.openedUrls()).toEqual([]);
  });

  test("a pinned window floats and says so", async () => {
    const app = await open();
    await app.waitFor("id:desktop-main");
    expect(await invoke(app, "desktop_get_window_pinned")).toMatchObject({ ok: true, value: { pinned: false } });
    expect(await invoke(app, "desktop_set_window_pinned", { pinned: true })).toMatchObject({ ok: true, value: { pinned: true } });
    expect(await invoke(app, "desktop_get_window_pinned")).toMatchObject({ ok: true, value: { pinned: true } });
  });

  test("New Window opens another app window with its own bridge, and close closes only the window that asked", async () => {
    const app = await open();
    await app.waitFor("id:desktop-main");
    await invoke(app, "desktop_new_window");
    await app.waitFor("id:desktop-window-1");
    expect(app.windowIds()).toEqual(["main", "window-1"]);
    await invoke(app, "desktop_close_current_window", {}, "window-1");
    expect(app.windowIds()).toEqual(["main"]);
  });

  test("a command this build does not carry out fails as an unknown command", async () => {
    const app = await open();
    await app.waitFor("id:desktop-main");
    expect(await invoke(app, "desktop_unknown_test_command", {})).toMatchObject({ ok: false, error: "Unknown desktop command: desktop_unknown_test_command" });
  });
});

describe("desktop bridge: deep links", () => {
  test("a session link waits until the main window asks for it", async () => {
    const app = await open({ urlScheme: "openchamber-testbuild://session/ses_abc?message=msg_1&host=box" });
    await app.waitFor("id:desktop-main");
    expect(dispatched(app, "openchamber:open-session")).toEqual([]);
    expect(await invoke(app, "desktop_take_pending_session_links")).toMatchObject({ ok: true, value: [
      { sessionId: "ses_abc", messageId: "msg_1", runtimeKey: "host:box" },
    ] });
    expect(await invoke(app, "desktop_take_pending_session_links")).toMatchObject({ ok: true, value: [] });

    await app.openWithUrl("openchamber-testbuild://session/ses_next");
    expect(dispatched(app, "openchamber:open-session").map((entry) => [entry.windowId, entry.detail])).toEqual([
      ["main", { sessionId: "ses_next" }],
    ]);
  });

  test("pending session links reach the main window on their own when it never asks", async () => {
    const app = await open({ urlScheme: "openchamber-testbuild://session/ses_late", clock: {} }, { fallbackMs: "500" });
    await app.waitFor("id:desktop-main");
    expect(dispatched(app, "openchamber:open-session")).toEqual([]);
    await app.clock!.runFor(600);
    expect(dispatched(app, "openchamber:open-session").map((entry) => entry.detail)).toEqual([{ sessionId: "ses_late" }]);
  });

  test("links of another scheme, a jump-list link that is not one session and unknown kinds open nothing", async () => {
    const app = await open();
    await app.waitFor("id:desktop-main");
    await invoke(app, "desktop_take_pending_session_links");
    await app.openWithUrl("openchamber-testbuild://session/a/b?source=jump-list");
    await app.openWithUrl("openchamber-testbuild://session/not-a-session?source=jump-list");
    await app.openWithUrl("openchamber-testbuild://nothing/here");
    await app.openWithUrl("openchamber://session/ses_abc");
    expect(dispatched(app, "openchamber:open-session")).toEqual([]);
  });

  test("a notification link opens its session on the machine it names", async () => {
    const app = await open();
    await app.waitFor("id:desktop-main");
    await invoke(app, "desktop_take_pending_session_links");
    await app.openWithUrl("openchamber-testbuild://notification/n1?session=ses_abc&host=box&message=msg_1");
    expect(dispatched(app, "openchamber:open-session").map((entry) => entry.detail)).toEqual([
      { sessionId: "ses_abc", messageId: "msg_1", runtimeKey: "host:box" },
    ]);
  });

  test("a second launch on Windows or Linux counts only its openchamber:// arguments as links", () => {
    expect(linksFromLaunchArgs(["--background", "openchamber://session/ses_x", "/tmp/file", "https://x.dev"])).toEqual(["openchamber://session/ses_x"]);
  });

  test("a build with its own scheme reads and makes only links of that scheme", () => {
    setDeepLinkScheme("openchamber-testbuild");
    try {
      expect(parseDeepLink("openchamber-testbuild://session/ses_a")?.value).toBe("ses_a");
      expect(parseDeepLink("openchamber://session/ses_a")).toBeNull();
      expect(sessionLinkForNotification({ sessionId: "ses_a", runtimeKey: "" }).startsWith("openchamber-testbuild://session/ses_a")).toBe(true);
      expect(linksFromLaunchArgs(["openchamber://session/ses_a", "openchamber-testbuild://session/ses_b"])).toEqual(["openchamber-testbuild://session/ses_b"]);
    } finally {
      setDeepLinkScheme("openchamber");
    }
  });

  test("a server address becomes a host key that a notification link carries and reads back", () => {
    const key = linkRuntimeKey("http://10.0.0.5:3000");
    expect(key).toMatch(/^host:server-[0-9a-f]{8}$/);
    expect(linkRuntimeKey("http://10.0.0.5:3000")).toBe(key);
    expect(linkRuntimeKey("http://10.0.0.6:3000")).not.toBe(key);
    expect(linkRuntimeKey("local")).toBe("local");
    expect(linkRuntimeKey("host:mac")).toBe("host:mac");
    const replaced = parseDeepLink(sessionLinkForNotification({ sessionId: "ses_a", runtimeKey: "host:mac~1" }));
    expect(replaced && sessionDeepLinkTarget(replaced).runtimeKey).toBe(linkRuntimeKey("host:mac~1"));
    const link = parseDeepLink(sessionLinkForNotification({ sessionId: "ses_a", runtimeKey: key }));
    expect(link && sessionDeepLinkTarget(link).runtimeKey).toBe(key);
    const here = ["http://10.0.0.5:3000", "host:mac~1"];
    expect([key, "http://10.0.0.5:3000", "host:mac~1", "host:mac", "host:mac~2"].map((made) => leadsTo(made, here))).toEqual([true, true, true, true, true]);
    expect(["host:other", "local", linkRuntimeKey("http://10.0.0.6:3000")].map((made) => leadsTo(made, here))).toEqual([false, false, false]);
  });

  test("an install link keeps only an https address", async () => {
    const app = await open();
    await app.waitFor("id:desktop-main");
    await app.openWithUrl("openchamber-testbuild://extensions/install?url=https%3A%2F%2Fexample.com%2Fext.json");
    await app.openWithUrl("openchamber-testbuild://themes/install?url=http%3A%2F%2Fexample.com%2Ftheme.json");
    expect(await invoke(app, "desktop_take_pending_extension_installs")).toMatchObject({ ok: true, value: ["https://example.com/ext.json"] });
    expect(await invoke(app, "desktop_take_pending_theme_installs")).toMatchObject({ ok: true, value: [] });
  });
});

describe("desktop bridge: external links and paths", () => {
  test("web and mail links open outside the app, other schemes do not", async () => {
    const app = await open();
    await app.waitFor("id:desktop-main");
    expect(await invoke(app, "desktop_open_external_url", { url: "https://openchamber.dev/docs" })).toMatchObject({ ok: true });
    expect(await invoke(app, "desktop_open_external_url", { url: "mailto:team@example.com?subject=Hi" })).toMatchObject({ ok: true });
    expect(await invoke(app, "desktop_open_external_url", { url: "javascript:alert(1)" })).toMatchObject({ ok: false });
    expect(await invoke(app, "desktop_open_external_url", { url: "mailto:team@example.com?x-header=1" })).toMatchObject({ ok: false });
    expect(await invoke(app, "desktop_open_external_url", { url: "file:///etc/passwd" })).toMatchObject({ ok: false });
    expect(await invoke(app, "desktop_open_external_url", { url: "" })).toMatchObject({ ok: false, error: "URL is required" });
    expect(app.openedUrls()).toEqual(["https://openchamber.dev/docs", "mailto:team@example.com?subject=Hi"]);
  });

  test("a path that is relative or missing is refused before anything opens", async () => {
    const app = await open();
    await app.waitFor("id:desktop-main");
    expect(await invoke(app, "desktop_reveal_path", { path: "relative/file.txt" })).toMatchObject({ ok: false });
    expect(await invoke(app, "desktop_open_path", { path: "/nonexistent/openchamber-desktop-test" })).toMatchObject({
      ok: false,
      error: "Path does not exist: /nonexistent/openchamber-desktop-test",
    });
  });
});

describe("desktop bridge: dialogs", () => {
  test("a checked path and a dialog reach NSH's file services, whose answer comes back as it is", async () => {
    const app = await open();
    await app.waitFor("id:desktop-main");
    const noFileServices = "this platform has no file dialogs, file manager or trash";
    expect(await invoke(app, "desktop_reveal_path", { path: "/" })).toMatchObject({ ok: false, error: noFileServices });
    await app.host.send("desktop.dialog", { id: "dialog-1", options: { directory: true, title: "Select Working Directory" } });
    await app.waitUntil(() => entries(app).some((entry) => entry.kind === "result" && entry.id === "dialog-1"));
    expect(entries(app).find((entry) => entry.kind === "result" && entry.id === "dialog-1")).toMatchObject({ ok: false, error: noFileServices });
  });
});

describe("desktop bridge: the application menu", () => {
  test("the app menu pops up with the Electron app's items and hands their actions to the window", async () => {
    const app = await open();
    await app.waitFor("id:desktop-main");
    await invoke(app, "desktop_show_app_menu", { x: 12, y: 40, locale: "en" });
    const labels = (app.menu() ?? []).map((entry) => entry.label);
    expect(labels).toContain("OpenChamber > Settings");
    expect(labels).toContain("View > Toggle Terminal Dock");
    expect(labels).not.toContain("View > Reload");
    await app.chooseMenuItem("View > Toggle Terminal Dock");
    expect(dispatched(app, "openchamber:menu-action").map((entry) => [entry.windowId, entry.detail])).toEqual([["main", "toggle-terminal"]]);
  });

  test("the menu speaks the UI's language", async () => {
    const app = await open();
    await app.waitFor("id:desktop-main");
    await invoke(app, "desktop_show_app_menu", { locale: "uk" });
    expect((app.menu() ?? []).map((entry) => entry.label)).toContain("Довідка > Повідомити про помилку");
  });

  test("zoom items go out as zoom events", async () => {
    const app = await open();
    await app.waitFor("id:desktop-main");
    await invoke(app, "desktop_show_app_menu", {});
    await app.chooseMenuItem("Window > Zoom In");
    expect(dispatched(app, "openchamber:zoom").map((entry) => entry.detail)).toEqual(["zoom-in"]);
  });
});

describe("desktop bridge: an offered application menu", () => {
  const handlers = { action: () => {}, checkForUpdates: () => {}, openMiniChat: () => {}, newWindow: () => {}, closeTabOrWindow: () => {}, restart: () => {}, openExternal: () => {} };
  const labelsOf = (items: readonly (MenuItem | null | undefined | false)[]): string[] => items.flatMap((item) => (!item ? [] : "type" in item ? ["—"] : [item.label ?? item.role ?? ""]));
  const submenuOf = (menu: readonly MenuItem[], label: string): readonly (MenuItem | null | undefined | false)[] => {
    const found = menu.find((item) => "label" in item && item.label === label);
    return found && "submenu" in found ? found.submenu ?? [] : [];
  };

  test("only the offered actions show, the app's own items go into the app menu, and no separator is left dangling", () => {
    const menu = applicationMenu({
      platform: "macos",
      locale: "en",
      shortcuts: {},
      handlers,
      offered: new Set(["settings", "download-logs"]),
      appItems: [{ label: "What works in this test build" }],
    });
    expect(labelsOf(submenuOf(menu, "OpenChamber"))).toEqual(["What works in this test build", "—", "Settings", "Restart", "—", "hide", "hideOthers", "—", "quit"]);
    expect(labelsOf(submenuOf(menu, "File"))).toEqual(["Close"]);
    expect(labelsOf(submenuOf(menu, "Help"))).toEqual(["Show Diagnostics", "—", "Report a Bug", "Suggest a Feature", "—", "Join Discord"]);
    expect(labelsOf(submenuOf(menu, "View"))).not.toContain("Toggle Memory Debug");
  });
});

describe("desktop bridge: the system", () => {
  test("waking from sleep tells every window once per wake", async () => {
    const app = await open();
    await app.waitFor("id:desktop-main");
    expect(dispatched(app, "openchamber:system-resume")).toEqual([]);
    await app.wake();
    expect(dispatched(app, "openchamber:system-resume").map((entry) => entry.windowId)).toEqual(["main"]);
  });
});

describe("desktop bridge: listeners", () => {
  test("a bridge listener hears the window's events", async () => {
    const app = await open();
    await app.waitFor("id:desktop-main");
    await app.host.send("desktop.listen", { id: "l1", event: "openchamber:window-maximized-changed" });
    await invoke(app, "desktop_toggle_current_window_maximized");
    const heard = entries(app).flatMap((entry) => (entry.kind === "heard" ? [entry.payload] : []));
    expect(heard).toEqual([{ maximized: true }]);
  });
});

describe("desktop bridge: the tray", () => {
  const snapshot = {
    instanceName: "",
    usage: null,
    sessions: [
      { id: "ses_a", title: "Fix login", status: "busy", unseen: 0, hasError: false, directory: "/p", subtitle: "" },
      { id: "ses_b", title: "", status: "idle", unseen: 2, hasError: false, directory: "/p", subtitle: "" },
    ],
    approvals: [
      { kind: "permission", id: "per_1", sessionId: "ses_a", sessionTitle: "Fix login", label: "bash: rm", directory: "/p", canSave: true },
    ],
  };

  test("the menu lists approvals with their answers, sessions and the app's items, and its items hand over their actions", () => {
    const actions: TrayAction[] = [];
    const items = trayMenu(snapshot, "en", "macos", (action) => actions.push(action));
    const labels = items.map((item) => ("label" in item ? item.label : "—"));
    expect(labels).toEqual([
      "OpenChamber", "—", "Needs your attention", "⛔ Fix login — bash: rm", "—",
      "Sessions", "Fix login", "Untitled session", "—", "New Session", "New Mini Chat", "Show OpenChamber", "—", "Quit OpenChamber",
    ]);
    const approval = items[3];
    const answers = approval && "submenu" in approval ? approval.submenu ?? [] : [];
    const allowAlways = answers.find((item) => item && "label" in item && item.label === "Allow always");
    if (allowAlways && "onSelect" in allowAlways) allowAlways.onSelect?.();
    const session = items[6];
    if (session && "onSelect" in session) session.onSelect?.();
    expect(actions).toEqual([
      { type: "respond-permission", sessionId: "ses_a", id: "per_1", response: "always" },
      { type: "focus-session", sessionId: "ses_a", directory: "/p" },
    ]);
  });

  test("Windows and Linux get Show, Hide and Close instead of the macOS items", () => {
    const labels = trayMenu({ ...snapshot, approvals: [], sessions: [] }, "en", "linux", () => {}).map((item) => ("label" in item ? item.label : "—"));
    expect(labels.slice(-7)).toEqual(["New Session", "New Mini Chat", "—", "Show Window", "Hide Window", "—", "Close"]);
    expect(labels).toContain("No active sessions");
  });

  test("a build without mini chats leaves New Mini Chat out of the tray", () => {
    const labels = trayMenu({ ...snapshot, approvals: [], sessions: [] }, "en", "macos", () => {}, false).map((item) => ("label" in item ? item.label : "—"));
    expect(labels).toContain("New Session");
    expect(labels).not.toContain("New Mini Chat");
  });

  test("the tooltip counts sessions by the language's plural rules", () => {
    expect(trayTooltip({ busy: 1, error: 0, approvals: 1, unseen: 2 }, 2, "en")).toBe("OpenChamber — 2 sessions · 1 awaiting approval, 1 working, 2 unread");
    expect(trayTooltip({ busy: 0, error: 0, approvals: 0, unseen: 0 }, 0, "en")).toBe("OpenChamber — no active sessions");
  });

  test("an action that needs the UI waits until the main window says it listens", async () => {
    const app = await open();
    await app.waitFor("id:desktop-main");
    await app.host.send("desktop.trayAction", { type: "respond-permission", sessionId: "ses_a", id: "per_1", response: "once" });
    expect(dispatched(app, "openchamber:tray-action")).toEqual([]);
    await invoke(app, "desktop_tray_actions_ready");
    expect(dispatched(app, "openchamber:tray-action").map((entry) => entry.detail)).toEqual([
      { type: "respond-permission", sessionId: "ses_a", id: "per_1", response: "once" },
    ]);
    await app.host.send("desktop.trayAction", { type: "focus-session", sessionId: "ses_b", directory: "/p" });
    expect(dispatched(app, "openchamber:open-session").map((entry) => entry.detail)).toEqual([{ sessionId: "ses_b", directory: "/p" }]);
  });

  test("a tray snapshot from the main window is taken without error", async () => {
    const app = await open();
    await app.waitFor("id:desktop-main");
    expect(await invoke(app, "desktop_tray_update", { ...snapshot, dockBadgeCount: 3, dockUnreadSessions: [] })).toMatchObject({ ok: true, value: null });
  });
});

describe("desktop bridge: saved servers", () => {
  test("a server is saved, made the default and removed on its own, and the others stay", async () => {
    const app = await open();
    await app.waitFor("id:desktop-main");
    for (const id of ["a", "b"]) {
      expect(await invoke(app, "desktop_host_save", { host: { id, label: id, url: `http://${id}.test/` } })).toMatchObject({ ok: true, value: null });
    }
    expect(await invoke(app, "desktop_host_default_set", { id: "a" })).toMatchObject({ ok: true });
    expect(await invoke(app, "desktop_hosts_get")).toMatchObject({ value: { hosts: [{ id: "b" }, { id: "a" }], defaultHostId: "a" } });
    expect(await invoke(app, "desktop_host_remove", { id: "a" })).toMatchObject({ ok: true });
    expect(await invoke(app, "desktop_hosts_get")).toMatchObject({ value: { hosts: [{ id: "b" }], defaultHostId: "local" } });
    expect(await invoke(app, "desktop_host_save", { host: { id: "c", url: "ftp://c.test" } })).toMatchObject({ ok: false });
    expect(await invoke(app, "desktop_host_remove", { id: "" })).toMatchObject({ ok: false });
  });

  test("an SSH machine whose optional port is empty is saved", async () => {
    const app = await open();
    await app.waitFor("id:desktop-main");
    const machine = { id: "ssh-forge", nickname: "Forge", sshCommand: "ssh forge", localForward: { bindHost: "127.0.0.1", preferredLocalPort: 1 }, remoteOpenchamber: { mode: "external", preferredPort: 4321 } };
    expect(await invoke(app, "desktop_ssh_instances_set", { config: { instances: [machine] } }, "main", "preferredLocalPort")).toMatchObject({ ok: true, value: null });
    const { value } = await invoke(app, "desktop_ssh_instances_get");
    expect(value).toMatchObject({ instances: [{ id: "ssh-forge", nickname: "Forge", remoteOpenchamber: { mode: "external", preferredPort: 4321 } }] });
    expect(JSON.stringify(value)).not.toContain("preferredLocalPort");
  });
});

describe("desktop bridge: selection and theme files", () => {
  test("the Linux primary selection reads and writes, and a non-string write is refused", async () => {
    const written: string[] = [];
    const app = await open({
      platform: "linux",
      modules: {
        "openchamber-native": {
          "DesktopNative.readSelection": async () => "selected text",
          "DesktopNative.writeSelection": (text: string) => {
            written.push(text);
            return true;
          },
        },
      },
    });
    await app.waitFor("id:desktop-main");
    expect(await invoke(app, "desktop_clipboard_read_selection")).toMatchObject({ ok: true, value: "selected text" });
    expect(await invoke(app, "desktop_clipboard_write_selection", { text: "new selection" })).toMatchObject({ ok: true, value: true });
    expect(await invoke(app, "desktop_clipboard_write_selection", { text: 42 })).toMatchObject({ ok: true, value: false });
    expect(written).toEqual(["new selection"]);
  });

  test("a space preview reaches only the ports its open tunnels listen on", async () => {
    const space = "0123456789ab";
    const partition = `openchamber-space-preview:${space}`;
    const rules: { partition: string; allowed: string }[] = [];
    const app = await open({
      modules: {
        "openchamber-native": {
          "BrowserNative.engineDrafts": () => true,
          "BrowserNative.restrictSpacePreviews": async () => null,
          "BrowserNative.restrictPartition": async (name: string, allowed: string) => {
            rules.push({ partition: name, allowed });
            return null;
          },
        },
      },
    });
    await app.waitFor("id:desktop-main");
    const target = { baseUrl: "https://forge.example", port: 5173 };
    expect(await invoke(app, "desktop_space_preview_prepare", { spaceId: space })).toMatchObject({ ok: true, value: { ready: true } });
    expect(rules).toEqual([{ partition, allowed: "[]" }]);

    const opened = await invoke(app, "desktop_dev_tunnel_open", { ...target, spaceId: space });
    expect(opened).toMatchObject({ ok: true, value: { reused: false } });
    const port = /"localPort":(\d+)/.exec(JSON.stringify(opened))?.[1];
    expect(opened).toMatchObject({ value: { url: `http://openchamber-preview.localhost:${port}/` } });
    expect(rules.at(-1)).toEqual({ partition, allowed: JSON.stringify([`http://openchamber-preview.localhost:${port}/`, `ws://openchamber-preview.localhost:${port}/`]) });
    expect(await invoke(app, "desktop_dev_tunnel_open", { ...target, spaceId: space })).toMatchObject({ ok: true, value: { reused: true } });

    expect(await invoke(app, "desktop_dev_tunnel_close", target)).toMatchObject({ ok: true, value: { closed: false } });
    expect(await invoke(app, "desktop_dev_tunnel_close", { ...target, spaceId: space })).toMatchObject({ ok: true, value: { closed: true } });
    expect(rules.at(-1)).toEqual({ partition, allowed: "[]" });

    const before = rules.length;
    expect(await invoke(app, "desktop_dev_tunnel_open", target)).toMatchObject({ ok: true, value: { reused: false } });
    expect(await invoke(app, "desktop_dev_tunnel_open", { ...target, spaceId: "../host" })).toMatchObject({ ok: false });
    expect(await invoke(app, "desktop_space_preview_prepare", { spaceId: "../host" })).toMatchObject({ ok: false });
    expect(rules).toHaveLength(before);
    await invoke(app, "desktop_dev_tunnel_close", target);
  });

  test("other desktops carry no selection command", async () => {
    const app = await open();
    await app.waitFor("id:desktop-main");
    expect(await invoke(app, "desktop_clipboard_read_selection")).toMatchObject({ ok: false, error: "Unknown desktop command: desktop_clipboard_read_selection" });
    expect(await invoke(app, "desktop_clipboard_write_selection", { text: "x" })).toMatchObject({ ok: false });
  });

  test("the theme picker hands over the file's name, size and text, and nothing on cancel", async () => {
    let picked = [{ name: "theme.jsonc", data: new TextEncoder().encode("// theme") }];
    const app = await open();
    app.onPick(() => picked);
    await app.waitFor("id:desktop-main");
    expect(await invoke(app, "desktop_pick_theme_file")).toMatchObject({ ok: true, value: { name: "theme.jsonc", size: 8, text: "// theme" } });
    picked = [];
    expect(await invoke(app, "desktop_pick_theme_file")).toMatchObject({ ok: true, value: null });
  });
});

describe("desktop bridge: the updater", () => {
  const shell = { version: "0.0.1", build: 1, nshVersion: "0.9.0", packages: false };
  const update = { version: "0.0.2", notes: "Faster tray", url: "https://downloads.openchamber.dev/desktop-nsh/stable/OpenChamber.tar.gz", canInstall: true, shell: false };

  test("a development run has no updater, and says so", async () => {
    const app = await open();
    await app.waitFor("id:desktop-main");
    expect(await invoke(app, "desktop_get_auto_update")).toMatchObject({ ok: true, value: { supported: false } });
    expect(await invoke(app, "desktop_check_for_updates")).toMatchObject({ ok: false, error: "Updates are not available in this build" });
  });

  test("a newer version is offered in the shape packages/ui reads, on the chosen channel", async () => {
    const channels: (string | null)[] = [];
    const app = await open({
      modules: {
        "nsh/updater": {
          shellInfo: shell,
          checkForUpdate: (options: { channel?: string | null }) => {
            channels.push(options.channel ?? null);
            return update;
          },
        },
      },
    });
    await app.waitFor("id:desktop-main");
    expect(await invoke(app, "desktop_get_update_channel")).toMatchObject({ ok: true, value: { channel: "stable" } });
    expect(await invoke(app, "desktop_check_for_updates")).toMatchObject({
      ok: true,
      value: { available: true, downloaded: false, currentVersion: "0.0.0", version: "0.0.2", body: "Faster tray", date: null },
    });
    expect(await invoke(app, "desktop_set_update_channel", { channel: "canary" })).toMatchObject({ ok: true, value: { channel: "canary" } });
    await invoke(app, "desktop_check_for_updates");
    expect(await invoke(app, "desktop_set_update_channel", { channel: "beta" })).toMatchObject({ ok: false });
    expect(channels).toEqual([null, "canary"]);
  });

  test("an installation that cannot replace itself is told to update by hand", async () => {
    const app = await open({ modules: { "nsh/updater": { shellInfo: shell, checkForUpdate: () => ({ ...update, canInstall: false }) } } });
    await app.waitFor("id:desktop-main");
    expect(await invoke(app, "desktop_check_for_updates")).toMatchObject({ ok: true, value: { available: true, installBlocked: "manual-install" } });
    expect(await invoke(app, "desktop_download_and_install_update")).toMatchObject({ ok: false, error: "This installation cannot update itself" });
  });

  test("a download reports its start and end, waits to install on quit, and Restart installs it", async () => {
    const calls: string[] = [];
    const app = await open({
      modules: {
        "nsh/updater": {
          shellInfo: shell,
          checkForUpdate: () => update,
          downloadUpdate: () => {
            calls.push("download");
            return null;
          },
          installOnQuit: () => {
            calls.push("installOnQuit");
            return null;
          },
          installAndRestart: () => {
            calls.push("installAndRestart");
            return null;
          },
        },
      },
    });
    await app.waitFor("id:desktop-main");
    expect(await invoke(app, "desktop_download_and_install_update")).toMatchObject({ ok: false, error: "No update to download: check for updates first" });
    await invoke(app, "desktop_check_for_updates");
    expect(await invoke(app, "desktop_download_and_install_update")).toMatchObject({ ok: true, value: null });
    expect(dispatched(app, "openchamber:update-progress").map((entry) => entry.detail)).toEqual([
      { event: "Started", data: { contentLength: null } },
      { event: "Finished", data: {} },
    ]);
    expect(dispatched(app, "openchamber:update-downloaded").map((entry) => entry.detail)).toEqual([{ version: "0.0.2" }]);
    expect(await invoke(app, "desktop_check_for_updates")).toMatchObject({ ok: true, value: { downloaded: true } });
    await invoke(app, "desktop_restart");
    expect(calls).toEqual(["download", "installOnQuit", "installAndRestart"]);
  });

  test("a second Restart joins the installation that runs, and a failed one can be tried again", async () => {
    let installs = 0;
    let fail: () => void = () => undefined;
    const app = await open({
      modules: {
        "nsh/updater": {
          shellInfo: shell,
          checkForUpdate: () => update,
          downloadUpdate: () => null,
          installOnQuit: () => null,
          installAndRestart: () => {
            installs += 1;
            return new Promise((_, reject) => { fail = () => reject(new Error("No space left")); });
          },
        },
      },
    });
    await app.waitFor("id:desktop-main");
    await invoke(app, "desktop_check_for_updates");
    await invoke(app, "desktop_download_and_install_update");
    const restarts = [invoke(app, "desktop_restart"), invoke(app, "desktop_restart")];
    await app.waitUntil(() => installs > 0);
    await invoke(app, "desktop_get_keep_awake");
    expect(installs).toBe(1);
    fail();
    expect(await Promise.all(restarts)).toMatchObject([{ ok: false }, { ok: false }]);
    expect(dispatched(app, "openchamber:quitting").map((entry) => entry.detail)).toEqual([true, false]);
    const again = invoke(app, "desktop_restart");
    await app.waitUntil(() => installs > 1);
    fail();
    expect(await again).toMatchObject({ ok: false });
  });
});

describe("desktop bridge: keep awake", () => {
  test("a saved mode is read back, an unknown one is refused and the old switch counts as always", async () => {
    const app = await open();
    await app.waitFor("id:desktop-main");
    expect(await invoke(app, "desktop_get_keep_awake")).toMatchObject({ ok: true, value: { mode: "off" } });
    expect(await invoke(app, "desktop_set_keep_awake", { mode: "working" })).toMatchObject({ ok: true, value: { mode: "working", active: false } });
    expect(await invoke(app, "desktop_get_keep_awake")).toMatchObject({ ok: true, value: { mode: "working" } });
    expect(await invoke(app, "desktop_set_keep_awake", { mode: "sometimes" })).toMatchObject({ ok: false });

    const older = await open({ storage: { "openchamber.desktop.keepAwake": "true" } });
    await older.waitFor("id:desktop-main");
    expect(await invoke(older, "desktop_get_keep_awake")).toMatchObject({ ok: true, value: { mode: "always" } });
  });
});

describe("desktop bridge: the person at the computer", () => {
  test("only recent input counts as active", async () => {
    for (const state of ["active", "idle", "locked", "unknown"]) {
      const app = await open({ modules: { "openchamber-native": { "SystemIdle.state": state } } });
      await app.waitFor("id:desktop-main");
      expect(await invoke(app, "desktop_get_system_idle_state")).toMatchObject({ ok: true, value: { state, active: state === "active" } });
    }
  });
});
