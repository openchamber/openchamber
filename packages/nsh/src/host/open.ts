import { openUrl } from "nsh";

import { isExternalHttpUrl, isMailtoUrl } from "@/lib/url";

export function openExternal(url: string, _target?: string, _features?: string): null {
  const address = String(url).trim();
  if (!isExternalHttpUrl(address) && !isMailtoUrl(address)) {
    console.warn(`openExternal: refused ${address.slice(0, 200)}: only http, https and mailto open outside the app`);
    return null;
  }
  const target = new URL(address).toString();
  void Promise.resolve().then(() => openUrl(target)).catch((error: Error) => {
    console.warn(`openExternal: could not open ${target}: ${error.message}`);
  });
  return null;
}
