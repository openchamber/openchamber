import type { UpdateInfo } from "@/lib/desktop";
import { runtimeFetch } from "@/lib/runtime-fetch";
import { parseUpdateCheckResponse } from "@/stores/useUpdateStore";

export async function checkRemoteServerUpdate(): Promise<UpdateInfo> {
  const query = new URLSearchParams({ appType: "web", instanceMode: "remote", reportUsage: "false" });
  const response = await runtimeFetch(`/api/openchamber/update-check?${query}`, { headers: { Accept: "application/json" } });
  if (!response.ok) throw new Error(`Server responded with ${response.status}`);
  return parseUpdateCheckResponse(await response.json());
}
