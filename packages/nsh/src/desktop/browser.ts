import { WebView } from "nsh";
import { BrowserNative } from "openchamber-native";
import type { WebViewRef } from "nsh";
import { z } from "zod";

import type { DesktopArgs } from "./bridge";
import type { DesktopValue } from "./shell";

const TOP_FRAME = "top";
const AGENT_POPUP_WINDOW_MS = 5_000;
const sentKey = z.enum(["Enter", "Tab", "Escape", "Backspace"]);
const colorScheme = z.enum(["system", "light", "dark"]).catch("system");

type BrowserPage = {
  ref: WebViewRef;
  url(): string;
  partition: string;
  setColorScheme?: (scheme: z.infer<typeof colorScheme>) => void;
};

const captureSchema = z.object({
  mime: z.enum(["image/jpeg", "image/png"]),
  base64: z.base64(),
  width: z.number().int().positive(),
  height: z.number().int().positive(),
});
const clearRequest = z.object({ partition: z.string().min(1), cookies: z.boolean().catch(false), cache: z.boolean().catch(false) });
const authResponse = z.object({
  requestId: z.string().min(1).max(64),
  credentials: z.object({ username: z.string(), password: z.string() }).nullable(),
});
const uploads = z.object({ files: z.array(z.object({ name: z.string().min(1), base64: z.base64() })).min(1) });
const captureRect = z.object({ x: z.number(), y: z.number(), width: z.number().positive(), height: z.number().positive() });
const stagedPaths = z.array(z.string());
const filePoint = z.object({ x: z.number(), y: z.number(), width: z.number(), height: z.number(), file: z.boolean() });
const faviconRequest = z.object({ url: z.string().trim().min(1) });
const FAVICON_MIME_TYPES = new Set(["image/x-icon", "image/vnd.microsoft.icon", "image/png", "image/jpeg", "image/gif", "image/webp", "image/svg+xml"]);
const MAX_FAVICON_BYTES = 512 * 1024;
const faviconSchema = z.object({ mime: z.string(), base64: z.base64(), size: z.number().int().nonnegative() });

export const browserOpenTabSchema = z.object({
  webContentsId: z.number(),
  url: z.string().min(1),
  background: z.boolean(),
  referrer: z.object({ url: z.string(), policy: z.string() }).optional(),
  sessionId: z.string().min(1).optional(),
});

export const browserAuthRequestSchema = z.object({
  requestId: z.string().min(1),
  webContentsId: z.number(),
  url: z.string(),
  realm: z.string(),
  retry: z.boolean(),
});

type AgentAction = { sessionId: string | null; endedAt: number | null };

const pages = new Map<number, BrowserPage>();
const agentActions = new Map<number, AgentAction>();

export function registerBrowserPage(id: number, page: BrowserPage): () => void {
  pages.set(id, page);
  if (BrowserNative.engineDrafts()) {
    void BrowserNative.watchAuth(page.ref, id).catch((error: Error) => console.warn(`[desktop] browser sign-in: ${error.message}`));
    void BrowserNative.watchOpenWindows(page.ref, id, page.partition).catch((error: Error) => console.warn(`[desktop] browser windows: ${error.message}`));
  }
  return () => {
    if (pages.get(id) === page) pages.delete(id);
    agentActions.delete(id);
  };
}

export function browserAgentSession(id: number): { sessionId: string | null } | null {
  const action = agentActions.get(id);
  if (!action) return null;
  if (action.endedAt !== null && Date.now() - action.endedAt >= AGENT_POPUP_WINDOW_MS) {
    agentActions.delete(id);
    return null;
  }
  return { sessionId: action.sessionId };
}

const pageId = z.object({ webContentsId: z.number().int() });
const colorSchemeRequest = pageId.extend({ scheme: colorScheme });
const point = z.object({ x: z.number().refine(Number.isFinite), y: z.number().refine(Number.isFinite), frameId: z.string().optional() });
const driveSchema = z.looseObject({
  webContentsId: z.number().int(),
  op: z.string(),
  frameId: z.string().optional(),
  expression: z.string().optional(),
  text: z.string().optional(),
  key: z.string().optional(),
  expiresAt: z.number().optional(),
});
const agentActionSchema = z.object({ webContentsId: z.number().int(), active: z.boolean(), sessionId: z.string().nullable().optional() });
const jsonValue = z.json();

function pageFor(args: DesktopArgs): BrowserPage {
  const page = pages.get(pageId.parse(args).webContentsId);
  if (!page) throw new Error("This browser page is gone");
  return page;
}

export async function evaluateInPage(ref: WebViewRef, world: "openchamber-agent" | "openchamber-annotation", script: string): Promise<z.infer<typeof jsonValue>> {
  return jsonValue.parse(JSON.parse(await BrowserNative.evaluatePage(ref, world, script.trim().replace(/;+$/, ""))));
}

export async function capturePageImage(ref: WebViewRef): Promise<z.infer<typeof captureSchema>> {
  return captureSchema.parse(JSON.parse(await BrowserNative.capturePage(ref)));
}

function topFrameOnly(frameId: string | undefined): void {
  if (frameId && frameId !== TOP_FRAME) throw new Error("That frame is gone from the page; take a new snapshot");
}

function notExpired(expiresAt: number | undefined): void {
  if (expiresAt !== undefined && Date.now() >= expiresAt) throw new Error("Browser keyboard action expired");
}

async function drive(args: DesktopArgs): Promise<DesktopValue> {
  const request = driveSchema.safeParse(args);
  if (!request.success) throw new Error("A browser driver step needs its operation");
  const page = pageFor(args);
  const { op } = request.data;
  switch (op) {
    case "frames":
      return [{ frameId: TOP_FRAME, parentFrameId: null, url: page.url() }];
    case "frameOrigin":
      topFrameOnly(request.data.frameId);
      return { x: 0, y: 0 };
    case "evaluate": {
      topFrameOnly(request.data.frameId);
      if (!BrowserNative.engineDrafts()) throw new Error("This platform cannot run scripts in the page");
      return evaluateInPage(page.ref, "openchamber-agent", request.data.expression ?? "null");
    }
    case "click": {
      const at = point.parse(args);
      topFrameOnly(at.frameId);
      await requireInput();
      page.ref.sendInput({ type: "click", x: at.x, y: at.y });
      return null;
    }
    case "insertText": {
      topFrameOnly(request.data.frameId);
      notExpired(request.data.expiresAt);
      await requireInput();
      page.ref.sendInput({ type: "text", text: request.data.text ?? "" });
      return null;
    }
    case "press": {
      notExpired(request.data.expiresAt);
      const key = sentKey.safeParse(request.data.key);
      if (!key.success) throw new Error(`The key ${request.data.key ?? ""} cannot be pressed in this build`);
      await requireInput();
      page.ref.sendInput({ type: "key", key: key.data });
      return null;
    }
    case "setFiles": {
      topFrameOnly(request.data.frameId);
      if (!BrowserNative.engineDrafts()) throw new Error("Attaching files is not available in this build");
      const files = stagedPaths.parse(args.files ?? []);
      const target = filePoint.parse(await evaluateInPage(page.ref, "openchamber-agent", fileInputScript(request.data.expression ?? "null")));
      if (!target.file) throw new Error("That element is not a file input");
      if (target.width <= 0 || target.height <= 0) throw new Error("The file input is hidden; click the control that opens it instead");
      await requireInput();
      await BrowserNative.grantFiles(page.ref, JSON.stringify(files));
      page.ref.sendInput({ type: "click", x: target.x + target.width / 2, y: target.y + target.height / 2 });
      return { files: files.length };
    }
    default:
      throw new Error(`The browser driver step ${op} is not available in this build`);
  }
}

function faviconScript(url: string): string {
  return `(async () => { const response = await fetch(${JSON.stringify(url)}, { credentials: "include", redirect: "follow" }); `
    + `if (!response.ok) throw new Error("Favicon request failed (" + response.status + ")"); `
    + `const mime = (response.headers.get("content-type") || "").split(";")[0].trim().toLowerCase(); `
    + `const bytes = new Uint8Array(await response.arrayBuffer()); if (bytes.length > ${MAX_FAVICON_BYTES}) throw new Error("Favicon is not a usable size"); `
    + `let text = ""; for (let i = 0; i < bytes.length; i += 32768) text += String.fromCharCode.apply(null, bytes.subarray(i, i + 32768)); `
    + `return { mime, base64: btoa(text), size: bytes.length }; })()`;
}

async function fetchFavicon(args: DesktopArgs): Promise<DesktopValue> {
  const page = pageFor(args);
  if (page.partition.startsWith("openchamber-space-preview:")) throw new Error("A space page has no favicon to fetch");
  const { url } = faviconRequest.parse(args);
  let target: URL;
  try {
    target = new URL(url);
  } catch {
    throw new Error("A favicon URL is required");
  }
  if (target.protocol !== "http:" && target.protocol !== "https:") throw new Error("Unsupported favicon URL");
  const { value } = await page.ref.evaluate(faviconScript(target.href), { timeout: 10_000 });
  const icon = faviconSchema.parse(value);
  if (!FAVICON_MIME_TYPES.has(icon.mime)) throw new Error("Favicon is not an image");
  const padding = icon.base64.endsWith("==") ? 2 : icon.base64.endsWith("=") ? 1 : 0;
  const decoded = Math.floor((icon.base64.length * 3) / 4) - padding;
  if (decoded === 0 || decoded > MAX_FAVICON_BYTES) throw new Error("Favicon is not a usable size");
  return { dataUrl: `data:${icon.mime};base64,${icon.base64}` };
}

function fileInputScript(expression: string): string {
  return `(() => { const el = (${expression}); const r = el && el.getBoundingClientRect ? el.getBoundingClientRect() : null; `
    + `return { x: r ? r.left : 0, y: r ? r.top : 0, width: r ? r.width : 0, height: r ? r.height : 0, `
    + `file: !!el && el.tagName === "INPUT" && el.type === "file" }; })()`;
}

async function requireInput(): Promise<void> {
  if (!(await WebView.inputAvailable())) throw new Error("This platform cannot give the page input");
}

export function browserCommands(): Map<string, (args: DesktopArgs) => Promise<DesktopValue>> {
  const commands = new Map<string, (args: DesktopArgs) => Promise<DesktopValue>>([
    ["desktop_browser_drive", drive],
    ["desktop_browser_agent_action", async (args) => {
      const request = agentActionSchema.safeParse(args);
      if (!request.success) throw new Error("An agent action mark needs active and a session id or null");
      pageFor(args);
      const { webContentsId, active, sessionId } = request.data;
      BrowserNative.setAgentAction(webContentsId, active, sessionId ?? null);
      if (active) agentActions.set(webContentsId, { sessionId: sessionId ?? null, endedAt: null });
      else {
        const action = agentActions.get(webContentsId);
        if (action && action.endedAt === null) action.endedAt = Date.now();
      }
      return { active };
    }],
    ["desktop_browser_keep_page_focused", async (args) => {
      pageFor(args);
      return { focused: false };
    }],
    ["desktop_browser_set_color_scheme", async (args) => {
      const { scheme } = colorSchemeRequest.parse(args);
      const page = pageFor(args);
      if (!page.setColorScheme) throw new Error("This page could not be reached to change its appearance");
      page.setColorScheme(scheme);
      return { scheme };
    }],
    ["desktop_browser_stage_upload", async (args) => ({
      paths: stagedPaths.parse(JSON.parse(BrowserNative.stageUpload(JSON.stringify(uploads.parse(args).files)))),
    })],
  ]);
  commands.set("desktop_browser_fetch_favicon", fetchFavicon);
  if (BrowserNative.captures()) {
    commands.set("desktop_capture_page_rect", async (args) => {
      const { x, y, width, height } = captureRect.parse(args);
      return captureSchema.parse(JSON.parse(await BrowserNative.captureWindow(x, y, width, height)));
    });
  }
  if (BrowserNative.engineDrafts()) {
    commands.set("desktop_browser_capture_page", async (args) => capturePageImage(pageFor(args).ref));
    commands.set("desktop_browser_clear_data", async (args) => {
      const { partition, cookies, cache } = clearRequest.parse(args);
      return { cleared: await BrowserNative.clearPartition(partition, cookies, cache) };
    });
    commands.set("desktop_browser_auth_respond", async (args) => {
      const { requestId, credentials } = authResponse.parse(args);
      return { answered: await BrowserNative.respondAuth(requestId, credentials?.username ?? null, credentials?.password ?? null) };
    });
  }
  return commands;
}
