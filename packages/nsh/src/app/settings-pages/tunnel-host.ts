import { Picker } from "nsh";
import { z } from "zod";

import { requestFileAccess } from "@/lib/desktop";
import { loadDesktopSettings, updateDesktopSettings } from "@/lib/persistence";
import { runtimeFetch, type RuntimeFetchOptions } from "@/lib/runtime-fetch";
import { getRuntimeApiBaseUrl } from "@/lib/runtime-switch";

import type { TunnelSettingsHost } from "../../ui/tunnel-settings";

const mode = z.enum(["quick", "managed-remote", "managed-local", "serve", "funnel"]);
const preset = z.object({ id: z.string(), name: z.string(), hostname: z.string() });
const session = z.object({
  sessionId: z.string(),
  mode: mode.nullable(),
  status: z.enum(["active", "inactive"]),
  inactiveReason: z.string().nullable().optional(),
  createdAt: z.number(),
  lastSeenAt: z.number(),
  expiresAt: z.number(),
  publicUrl: z.string().nullable().optional(),
});

const checkSchema = z.object({
  available: z.boolean().optional(),
  provider: z.string().nullable().optional(),
  version: z.string().nullable().optional(),
  dependency: z.string().nullable().optional(),
  installCommand: z.string().nullable().optional(),
  platform: z.string().nullable().optional(),
});

const statusSchema = z.object({
  active: z.boolean(),
  enterpriseMode: z.boolean().optional(),
  url: z.string().nullable(),
  mode: mode.optional(),
  hasManagedRemoteTunnelToken: z.boolean().optional(),
  managedRemoteTunnelHostname: z.string().nullable().optional(),
  hasBootstrapToken: z.boolean().optional(),
  bootstrapExpiresAt: z.number().nullable().optional(),
  managedRemoteTunnelTokenPresetIds: z.array(z.string()).optional(),
  managedRemoteTunnelPresets: z.array(preset).optional(),
  activeTunnelMode: mode.nullable().optional(),
  activeSessions: z.array(session).optional(),
  localPort: z.number().optional(),
  policy: z.string().optional(),
  ttlConfig: z.object({ bootstrapTtlMs: z.number().nullable().optional(), sessionTtlMs: z.number().optional() }).optional(),
});

const startSchema = z.object({
  ok: z.boolean().optional(),
  error: z.string().optional(),
  url: z.string().optional(),
  connectUrl: z.string().nullable().optional(),
  bootstrapExpiresAt: z.number().nullable().optional(),
  activeTunnelMode: mode.nullable().optional(),
  mode: mode.optional(),
  activeSessions: z.array(session).optional(),
  managedRemoteTunnelTokenPresetIds: z.array(z.string()).optional(),
  localPort: z.number().optional(),
  replacedTunnel: z.boolean().optional(),
  revokedBootstrapCount: z.number().optional(),
  invalidatedSessionCount: z.number().optional(),
  approvalUrl: z.string().optional(),
});

const providersSchema = z.object({
  providers: z.array(z.object({
    provider: z.string(),
    modes: z.array(z.object({ key: mode, label: z.string(), httpsPorts: z.array(z.number()).optional() })).optional(),
  })).optional(),
});

const readJson = async <T>(response: Response, schema: z.ZodType<T>): Promise<T> => {
  if (!response.ok) throw new Error(`Tunnel request failed: ${response.status}`);
  return schema.parse(await response.json());
};

export const tunnelHost: TunnelSettingsHost = {
  check: async (provider, signal) => {
    const options: RuntimeFetchOptions = {};
    if (provider) options.query = { provider };
    if (signal) options.signal = signal;
    return readJson(await runtimeFetch("/api/openchamber/tunnel/check", options), checkSchema);
  },
  status: async (signal) => readJson(await runtimeFetch("/api/openchamber/tunnel/status", { signal }), statusSchema),
  providers: async (signal) => (await readJson(await runtimeFetch("/api/openchamber/tunnel/providers", { signal }), providersSchema)).providers ?? [],
  start: async (request) => {
    const response = await runtimeFetch("/api/openchamber/tunnel/start", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(request),
    });
    return startSchema.parse(await response.json());
  },
  stop: async () => {
    await runtimeFetch("/api/openchamber/tunnel/stop", { method: "POST" });
  },
  readSettings: () => loadDesktopSettings(),
  writeSettings: (payload) => updateDesktopSettings(payload),
};

export const pickTunnelConfig = async (): Promise<string | null> => {
  const filters = [{ name: "Config", extensions: ["yml", "yaml", "json"] }];
  const granted = await requestFileAccess({ filters });
  if (granted.success && granted.path?.trim()) return granted.path;
  const [picked] = await Picker.pickFiles({ multiple: false, filters });
  return picked?.name ?? null;
};

export const tunnelRuntimePort = (): number | null => {
  try {
    const port = Number(new URL(getRuntimeApiBaseUrl()).port);
    return Number.isFinite(port) && port > 0 ? port : null;
  } catch {
    return null;
  }
};
