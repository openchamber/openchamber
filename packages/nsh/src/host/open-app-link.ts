import { openUrl as openWithEngine } from "nsh";

import { isAppLinkUrl } from "@/lib/url";

export async function openConfirmedAppLink(url: string): Promise<{ opened: boolean }> {
  if (!isAppLinkUrl(url)) {
    console.warn("openConfirmedAppLink: refused an address: its scheme is reserved or not another app's");
    return { opened: false };
  }
  return openWithEngine(new URL(url.trim()).toString());
}
