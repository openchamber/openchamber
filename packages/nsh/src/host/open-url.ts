import { openUrl as openWithEngine } from "nsh";

import { isExternalHttpUrl, isMailtoUrl } from "@/lib/externalUrlSafety";

export async function openUrl(url: string): Promise<{ opened: boolean }> {
  const address = String(url).trim();
  if (!isExternalHttpUrl(address) && !isMailtoUrl(address)) {
    console.warn("openUrl: refused an address: only http, https and mailto open without asking");
    return { opened: false };
  }
  return openWithEngine(new URL(address).toString());
}
