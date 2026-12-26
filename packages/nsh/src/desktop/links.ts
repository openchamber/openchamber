const DEEP_LINK_SCHEME = /^[a-z][a-z0-9+.-]*$/;
let deepLinkProtocol = "openchamber";

export function setDeepLinkScheme(scheme: string): void {
  if (!DEEP_LINK_SCHEME.test(scheme)) throw new Error(`Not a URL scheme: ${scheme}`);
  deepLinkProtocol = scheme;
}

export function deepLinkScheme(): string {
  return deepLinkProtocol;
}
export const NOTIFICATION_LINK_TYPE = "notification";
export const INSTALL_LINK_TYPES: ReadonlySet<string> = new Set(["extensions", "themes"]);

const LOCAL_HOST_ID = "local";
const HOST_RUNTIME_KEY_PREFIX = "host:";
const SERVER_PLACE = /~\d+$/;

export type DeepLink = {
  type: string;
  value: string;
  raw: string;
};

export type SessionLinkTarget = {
  sessionId: string;
  messageId?: string;
  runtimeKey?: string;
  requireKnownSession?: true;
};

const JUMP_LIST_SESSION_ID = /^ses_[A-Za-z0-9_]{1,120}$/;

export function parseDeepLink(raw: string): DeepLink | null {
  const trimmed = raw.trim();
  if (!trimmed) return null;
  try {
    const url = new URL(trimmed);
    if (url.protocol !== `${deepLinkProtocol}:`) return null;
    const type = url.hostname;
    if (!type) return null;
    const segments = url.pathname.split("/").filter(Boolean);
    const value = segments.length > 0 ? decodeURIComponent(segments.join("/")) : "";
    if (url.searchParams.get("source") === "jump-list"
      && (type !== "session" || !JUMP_LIST_SESSION_ID.test(value) || segments.length !== 1)) return null;
    return { type, value, raw: trimmed };
  } catch {
    return null;
  }
}

export function readDeepLinkQueryParam(raw: string, name: string): string | null {
  try {
    const value = new URL(raw).searchParams.get(name);
    return value && value.trim() ? value.trim() : null;
  } catch {
    return null;
  }
}

export function runtimeKeyForDeepLinkHost(hostId: string | null): string {
  const id = hostId?.trim() ?? "";
  if (!id) return "";
  return id === LOCAL_HOST_ID ? LOCAL_HOST_ID : `${HOST_RUNTIME_KEY_PREFIX}${id}`;
}

export function linkRuntimeKey(runtimeKey: string): string {
  const key = runtimeKey.trim();
  if (key.startsWith(HOST_RUNTIME_KEY_PREFIX)) return key.replace(SERVER_PLACE, "");
  if (!key || key === LOCAL_HOST_ID) return key;
  let hash = 0x811c9dc5;
  for (let index = 0; index < key.length; index += 1) {
    hash = Math.imul(hash ^ key.charCodeAt(index), 0x01000193) >>> 0;
  }
  return `${HOST_RUNTIME_KEY_PREFIX}server-${hash.toString(16).padStart(8, "0")}`;
}

export function leadsTo(runtimeKey: string, names: readonly string[]): boolean {
  return names.map(linkRuntimeKey).includes(linkRuntimeKey(runtimeKey));
}

export function deepLinkHostForRuntimeKey(runtimeKey: string | null | undefined): string {
  const key = runtimeKey?.trim() ?? "";
  if (key === LOCAL_HOST_ID) return LOCAL_HOST_ID;
  return key.startsWith(HOST_RUNTIME_KEY_PREFIX) ? key.slice(HOST_RUNTIME_KEY_PREFIX.length).replace(SERVER_PLACE, "") : "";
}

export function sessionDeepLinkTarget(link: DeepLink): SessionLinkTarget {
  const target: SessionLinkTarget = { sessionId: link.value };
  if (readDeepLinkQueryParam(link.raw, "source") === "jump-list") target.requireKnownSession = true;
  const messageId = readDeepLinkQueryParam(link.raw, "message");
  if (messageId) target.messageId = messageId;
  const runtimeKey = runtimeKeyForDeepLinkHost(readDeepLinkQueryParam(link.raw, "host"));
  if (runtimeKey) target.runtimeKey = runtimeKey;
  return target;
}

export function installLinkEvent(type: string): string {
  return type === "themes" ? "openchamber:install-theme" : "openchamber:install-extension";
}

export function installLinkUrl(link: DeepLink): string | null {
  if (link.value !== "install") return null;
  try {
    const url = new URL(new URL(link.raw).searchParams.get("url")?.trim() ?? "");
    return url.protocol === "https:" ? url.href : null;
  } catch {
    return null;
  }
}

export function sessionLinkForNotification(target: { sessionId: string; runtimeKey?: string | null; messageId?: string | null }): string {
  const url = new URL(`${deepLinkProtocol}://session/${encodeURIComponent(target.sessionId)}`);
  const host = deepLinkHostForRuntimeKey(target.runtimeKey);
  if (host) url.searchParams.set("host", host);
  if (target.messageId) url.searchParams.set("message", target.messageId);
  return url.href;
}

export function linksFromLaunchArgs(args: readonly string[]): string[] {
  return args.filter((arg) => arg.startsWith(`${deepLinkProtocol}://`));
}

export type WorkflowRunTarget = { runId: string; directory: string; runtimeKey?: string };

export function workflowRunLinkTarget(link: DeepLink): WorkflowRunTarget | null {
  const runId = link.value.trim();
  const directory = readDeepLinkQueryParam(link.raw, "dir");
  if (!runId || !directory) return null;
  const target: WorkflowRunTarget = { runId, directory };
  const runtimeKey = runtimeKeyForDeepLinkHost(readDeepLinkQueryParam(link.raw, "host"));
  if (runtimeKey) target.runtimeKey = runtimeKey;
  return target;
}

export function workflowRunLink(target: { runId: string; directory: string; runtimeKey?: string | null }): string {
  const query = new URLSearchParams({ dir: target.directory });
  const host = deepLinkHostForRuntimeKey(target.runtimeKey);
  if (host) query.set("host", host);
  return `${deepLinkProtocol}://workflow-run/${encodeURIComponent(target.runId)}?${query.toString()}`;
}
