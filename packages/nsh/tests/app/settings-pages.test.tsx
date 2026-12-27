import { describe, expect, open, test } from "nsh/test";
import type { App } from "nsh/test";

type Record = { gitCalls: string[]; loadProviders: { directory: string | null; source: string }[]; behaviorRequests: string[] };

const RECORD_KEY = "settings-pages.record";
const read = (app: App): Record => JSON.parse(app.storage()[RECORD_KEY] ?? '{"gitCalls":[],"loadProviders":[],"behaviorRequests":[]}');

const openApp = () => open("./settings-pages-app.tsx", { platform: "macos", width: 1280, height: 900 });

describe("the settings pages registry on real stores and runtime APIs", () => {
  test("External tunnel shows the missing dependency when the inactive server has no provider metadata", async () => {
    const app = await openApp();
    await app.press("id:show-tunnel");
    await app.waitFor("text:cloudflared was not found.");
    expect(app.shows("text:Failed to check tunnel availability")).toBe(false);
    expect(app.shows("text:Start tunnel")).toBe(true);
  });

  test("the Shortcuts page searches the app's real actions", async () => {
    const app = await openApp();
    await app.press("id:show-shortcuts");
    const shortcuts = "id:shortcuts-page-shortcuts";
    await app.waitFor(`${shortcuts}-row-new_chat`);
    await app.type(`${shortcuts}-search >> label:Search`, "open settings");
    await app.waitFor(`${shortcuts}-binding-open_settings`);
    expect(app.shows(`${shortcuts}-row-new_chat`)).toBe(false);
  });

  test("the Git page lists the identities and the global identity the runtime's git API answers", async () => {
    const app = await openApp();
    await app.waitUntil(() => app.shows("text:Work identity"));
    expect(app.shows("text:System identity")).toBe(true);
    expect(app.shows("text:global@example.com")).toBe(true);
    const calls = read(app).gitCalls;
    expect(calls).toContain("getGitIdentities");
    expect(calls).toContain("getGlobalGitIdentity");
  });

  test("deleting an identity calls the runtime's git API and reports the store's success", async () => {
    const app = await openApp();
    await app.waitUntil(() => app.shows("text:Work identity"));
    await app.press("id:delete-work");
    await app.waitUntil(() => read(app).gitCalls.includes("deleted:true"));
    expect(read(app).gitCalls).toContain("deleteGitIdentity:work");
  });

  test("saving an edited identity calls the runtime's git API with the merged profile and reports success", async () => {
    const app = await openApp();
    await app.waitUntil(() => app.shows("text:Work identity"));
    await app.press("id:rename-work");
    await app.waitUntil(() => read(app).gitCalls.includes("updated:false") || read(app).gitCalls.includes("updated:true"));
    expect(read(app).gitCalls).toContain("updateGitIdentity:work:Renamed identity");
    expect(read(app).gitCalls).toContain("updated:true");
  });

  test("Behavior opened from a session on a paired machine reads that machine's AGENTS.md and settings, never the hub's", async () => {
    const app = await openApp();
    await app.press("id:show-machine-behavior");
    await app.waitUntil(() => read(app).behaviorRequests.length >= 2);
    const route = encodeURIComponent("/nodes/0123456789ab@settings");
    expect(read(app).behaviorRequests).toContain(`GET /api/behavior/agents-md ${route}`);
    expect(read(app).behaviorRequests).toContain(`GET /api/behavior/settings ${route}`);
    expect(read(app).behaviorRequests.filter((entry) => entry.includes(" /api/behavior/") && entry.endsWith(" hub"))).toEqual([]);
  });

  test("MCP opened from a session on a paired machine reads that machine's MCP apps flag, never the hub's", async () => {
    const app = await openApp();
    await app.press("id:show-machine-mcp");
    const route = encodeURIComponent("/nodes/0123456789ab@settings");
    await app.waitUntil(() => read(app).behaviorRequests.some((entry) => entry.startsWith("GET /api/config/mcp-apps ")));
    expect(read(app).behaviorRequests).toContain(`GET /api/config/mcp-apps ${route}`);
    expect(read(app).behaviorRequests.filter((entry) => entry.startsWith("GET /api/config/mcp-apps ") && entry.endsWith(" hub"))).toEqual([]);
  });

  test("the Providers page loads the settings directory's providers and takes the open request off the UI store", async () => {
    const app = await openApp();
    expect(app.accessibility("id:opened-request")?.name).toBe("acme");
    await app.press("id:show-providers");
    await app.waitUntil(() => read(app).loadProviders.length > 0);
    expect(read(app).loadProviders[0]).toEqual({ directory: "/work/app", source: "settings:providers" });
    await app.waitUntil(() => app.accessibility("id:opened-request")?.name === "none");
  });
});
