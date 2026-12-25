import { z } from "zod";

import {
  isOpenCodeLatestVersionLookupFailed,
  isOpenCodeUpgradeSupported,
  resolveOpenCodeUpgradeStatusVersion,
} from "@/components/update/openCodeUpdateDedup";
import type { OpenCodeUpgradeStatus } from "@/components/update/openCodeUpgrade";
import { runtimeFetch } from "@/lib/runtime-fetch";
import { reloadOpenCodeConfiguration } from "@/stores/useAgentsStore";

import { subscribeOpenCodeUpdateAvailable } from "./catalog-events";
import type { OpenCodeUpdateToastProps } from "../ui/open-code-update-toast";

const upgradeStatusResponse = z.object({
  available: z.boolean().nullable().optional(),
  currentVersion: z.string().nullable().optional(),
  latestVersion: z.string().nullable().optional(),
  upgrade: z.object({ supported: z.boolean().nullable().optional() }).nullable().optional(),
});

const upgradeResponse = z.object({
  success: z.boolean().optional(),
  version: z.string().optional(),
  error: z.string().optional(),
});

async function fetchOpenCodeUpgradeStatus(): Promise<OpenCodeUpgradeStatus> {
  const response = await runtimeFetch("/api/opencode/upgrade-status", { headers: { Accept: "application/json" } });
  if (!response.ok) throw new Error(response.statusText || "OpenCode upgrade status check failed");
  const parsed = upgradeStatusResponse.safeParse(await response.json().catch(() => null));
  if (!parsed.success) throw new Error("OpenCode upgrade status check failed");
  const status = parsed.data;
  return {
    currentVersion: status.currentVersion?.trim() || null,
    availableVersion: resolveOpenCodeUpgradeStatusVersion(status) || null,
    latestVersionLookupFailed: isOpenCodeLatestVersionLookupFailed(status),
    supported: isOpenCodeUpgradeSupported(status),
  };
}

async function runOpenCodeUpgrade(fallbackError: string): Promise<string | null> {
  const response = await runtimeFetch("/api/opencode/upgrade", {
    method: "POST",
    headers: { "Content-Type": "application/json", Accept: "application/json" },
    body: JSON.stringify({}),
  });
  const parsed = upgradeResponse.safeParse(await response.json().catch(() => null));
  const payload = parsed.success ? parsed.data : null;
  if (!response.ok || payload?.success === false) {
    throw new Error(payload?.error || response.statusText || fallbackError);
  }
  return payload?.version ?? null;
}

export const OPENCODE_UPDATE_HOST: OpenCodeUpdateToastProps = {
  fetchOpenCodeUpgradeStatus,
  runOpenCodeUpgrade,
  reloadOpenCodeConfiguration,
  subscribeOpenCodeUpdateAvailable,
};
