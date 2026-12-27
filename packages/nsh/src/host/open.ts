
import { isExternalHttpUrl, isMailtoUrl } from "@/lib/externalUrlSafety";

import { openUrl } from "./open-url";

export function openExternal(url: string, _target?: string, _features?: string): null {
  const address = String(url).trim();
  if (!isExternalHttpUrl(address) && !isMailtoUrl(address)) {
    console.warn("openExternal: refused an address: only http, https and mailto open outside the app");
    return null;
  }
  const target = new URL(address).toString();
  void Promise.resolve().then(() => openUrl(target)).catch((error: Error) => {
    console.warn(`openExternal: the platform refused to open an address (${platformCode(error)})`);
  });
  return null;
}

function platformCode(error: Error): string {
  return /^ERR_[A-Z_]+/.exec(String(error?.message ?? ""))?.[0] ?? "no code";
}
